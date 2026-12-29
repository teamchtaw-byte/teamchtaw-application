import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../prisma/prisma.module";
import { Actor } from "../common/access";
import { FirebaseIdentity } from "./firebase.service";
import { AccountMailer } from "./account-links.service";

export const CODE_TTL_MS = 10 * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const MAX_ATTEMPTS = 5;
export const MAX_SENDS_PER_HOUR = 5;
const HOUR_MS = 60 * 60 * 1000;

class TooManyRequests extends HttpException {
  constructor(message: string) { super(message, HttpStatus.TOO_MANY_REQUESTS); }
}

// Vérification de l'adresse e-mail par un code à 6 chiffres envoyé par e-mail (à la place du lien Firebase).
@Injectable()
export class EmailCodeService {
  private logger = new Logger(EmailCodeService.name);
  constructor(
    private db: PrismaService,
    private config: ConfigService,
    private firebase: FirebaseIdentity,
    private mailer: AccountMailer,
  ) {}

  // Empreinte liée à l'utilisateur : un code ne vaut que pour son compte et n'est jamais stocké en clair.
  hash(userId: string, code: string) {
    return createHmac("sha256", this.config.getOrThrow<string>("JWT_ACCESS_SECRET")).update(`email-code:${userId}:${code}`).digest("hex");
  }

  private assertApplicable(actor: Actor) {
    if (!this.firebase.enabled) throw new BadRequestException("La vérification par code ne s’applique pas à ce mode de connexion.");
    if (actor.emailVerified !== false) throw new ConflictException("Votre adresse e-mail est déjà vérifiée.");
  }

  // Idempotent pendant le délai d'attente : un double appel (ouverture de l'écran, double clic) n'envoie qu'un e-mail.
  async send(actor: Actor): Promise<{ sent: boolean; retryAfter: number }> {
    this.assertApplicable(actor);
    const now = new Date();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const outcome = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${actor.id}::uuid FOR UPDATE`;
      const current = await tx.emailVerificationCode.findUnique({ where: { userId: actor.id } });
      if (current) {
        const wait = current.sentAt.getTime() + RESEND_COOLDOWN_MS - now.getTime();
        if (wait > 0) return { kind: "wait" as const, seconds: Math.ceil(wait / 1000) };
      }
      const window = current && now.getTime() - current.windowStart.getTime() < HOUR_MS ? current : null;
      if (window && window.sentInWindow >= MAX_SENDS_PER_HOUR) return { kind: "limited" as const };
      await tx.emailVerificationCode.upsert({
        where: { userId: actor.id },
        create: { userId: actor.id, codeHash: this.hash(actor.id, code), expiresAt: new Date(now.getTime() + CODE_TTL_MS) },
        update: {
          codeHash: this.hash(actor.id, code), expiresAt: new Date(now.getTime() + CODE_TTL_MS), attempts: 0, sentAt: now,
          windowStart: window ? window.windowStart : now, sentInWindow: window ? window.sentInWindow + 1 : 1,
        },
      });
      return { kind: "fresh" as const };
    });
    if (outcome.kind === "wait") return { sent: false, retryAfter: outcome.seconds };
    if (outcome.kind === "limited") throw new TooManyRequests("Trop de codes demandés. Réessayez dans une heure.");
    try { await this.mailer.sendVerificationCode(actor.email, code); }
    catch (error) {
      // Un e-mail non parti ne doit pas bloquer le renvoi pendant le délai d'attente.
      await this.db.emailVerificationCode.deleteMany({ where: { userId: actor.id } });
      throw error;
    }
    return { sent: true, retryAfter: Math.ceil(RESEND_COOLDOWN_MS / 1000) };
  }

  async verify(actor: Actor, code: string): Promise<{ verified: true }> {
    this.assertApplicable(actor);
    const now = new Date();
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${actor.id}::uuid FOR UPDATE`;
      const record = await tx.emailVerificationCode.findUnique({ where: { userId: actor.id } });
      if (!record || record.expiresAt <= now) return "expired" as const;
      if (record.attempts >= MAX_ATTEMPTS) return "locked" as const;
      const expected = Buffer.from(record.codeHash, "hex");
      const given = Buffer.from(this.hash(actor.id, code), "hex");
      if (expected.length === given.length && timingSafeEqual(expected, given)) return "match" as const;
      await tx.emailVerificationCode.update({ where: { userId: actor.id }, data: { attempts: { increment: 1 } } });
      return record.attempts + 1 >= MAX_ATTEMPTS ? "locked" as const : "wrong" as const;
    });
    if (result === "expired") throw new BadRequestException("Code expiré ou introuvable. Demandez un nouveau code.");
    if (result === "locked") throw new TooManyRequests("Trop d’essais. Demandez un nouveau code.");
    if (result === "wrong") throw new BadRequestException("Code incorrect. Vérifiez-le et réessayez.");
    const user = await this.db.user.findUnique({ where: { id: actor.id }, select: { firebaseUid: true, firstName: true, lastName: true, email: true, phone: true, role: true, status: true } });
    if (!user?.firebaseUid) throw new BadRequestException("Identité Firebase absente.");
    await this.firebase.markEmailVerified(user.firebaseUid);
    await this.db.$transaction([
      this.db.user.update({ where: { id: actor.id }, data: { emailVerified: true } }),
      this.db.emailVerificationCode.deleteMany({ where: { userId: actor.id } }),
    ]);
    // Sans attendre : un avis non parti ne doit jamais faire échouer la vérification de l’élève.
    if (user.role === "USER" && user.status === "PENDING")
      void this.mailer.sendRegistrationNotice(user).catch(() => this.logger.warn("Registration notice could not be delivered."));
    return { verified: true };
  }
}
