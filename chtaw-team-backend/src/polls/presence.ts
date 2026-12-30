import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsString, MaxLength } from "class-validator";
import { Admin, CurrentUser } from "../auth/security";
import { Actor } from "../common/access";
import { PrismaService } from "../prisma/prisma.module";
import { AttendanceService } from "./attendance.service";
import { isPresenceCode, nearestOpenSlot, presenceCode } from "./presence.rules";

export class PresenceScanDto {
  @IsString() @MaxLength(64) code!: string;
}
export class PresenceDecisionDto {
  @IsIn(["APPROVED", "REJECTED"]) status!: "APPROVED" | "REJECTED";
}
const slotInclude = { poll: { select: { id: true, question: true, group: { select: { name: true } } } } } as const;

@Injectable()
export class PresenceService {
  constructor(private db: PrismaService, private config: ConfigService, private attendance: AttendanceService) {}

  private secret() { return this.config.getOrThrow<string>("JWT_ACCESS_SECRET"); }

  async scan(actor: Actor, code: string) {
    if (actor.role !== "USER") throw new BadRequestException("Le scan de présence est réservé aux élèves.");
    if (!isPresenceCode(this.secret(), code)) throw new BadRequestException("QR code non reconnu.");
    const now = new Date();
    const zone = this.config.get<string>("NOTIFICATION_TIMEZONE", "Africa/Tunis");
    // La séance est déduite de l'élève (ses réservations ou séances obligatoires) et du jour.
    const slots = await this.db.pollOption.findMany({
      where: {
        startsAt: { gte: new Date(now.getTime() - 36 * 3600000), lte: new Date(now.getTime() + 36 * 3600000) },
        poll: { type: "SESSION", status: { not: "CANCELLED" }, archivedAt: null },
        OR: [
          { selections: { some: { vote: { userId: actor.id } } } },
          { marks: { some: { userId: actor.id, participant: { included: true } } } },
        ],
      },
      include: slotInclude,
      orderBy: { startsAt: "asc" },
    });
    const slot = nearestOpenSlot(slots, now, zone);
    if (!slot) throw new NotFoundException("Aucune séance à pointer aujourd’hui. Vérifiez votre réservation.");
    const scan = await this.db.presenceScan.upsert({
      where: { userId_optionId: { userId: actor.id, optionId: slot.id } },
      create: { userId: actor.id, optionId: slot.id },
      update: {},
    });
    return { status: scan.status, session: slot.poll.question, group: slot.poll.group.name, startsAt: slot.startsAt };
  }

  // Scan du QR de paiement : l'élève est sur place, sa réservation du jour passe « présent » sans attendre l'admin.
  async attendByPayment(userId: string) {
    const now = new Date();
    const zone = this.config.get<string>("NOTIFICATION_TIMEZONE", "Africa/Tunis");
    const slots = await this.db.pollOption.findMany({
      where: {
        startsAt: { gte: new Date(now.getTime() - 36 * 3600000), lte: new Date(now.getTime() + 36 * 3600000) },
        poll: { type: "SESSION", status: { not: "CANCELLED" }, archivedAt: null },
        selections: { some: { vote: { userId } } },
      },
      include: { poll: { select: { id: true, question: true, authorId: true, mandatoryAttendance: true } } },
    });
    const slot = nearestOpenSlot(slots, now, zone);
    if (!slot) return null;
    const pollId = slot.poll.id, key = { pollId, userId, optionId: slot.id };
    const selection = await this.db.pollVoteOption.findFirst({ where: { pollId, optionId: slot.id, vote: { userId } } });
    if (!selection) return null;
    let current: { attendance: string; version: number } = selection;
    let participantVersion: number | undefined;
    if (slot.poll.mandatoryAttendance) {
      const person = await this.db.sessionParticipant.findUnique({ where: { pollId_userId: { pollId, userId } } });
      if (!person?.included) return null;
      participantVersion = person.version;
      current = (await this.db.sessionMark.findUnique({ where: { pollId_userId_optionId: key } })) ?? { attendance: "NON_VERIFIE", version: 0 };
    }
    // Un « absent » posé par l'admin n'est pas écrasé par un scan.
    if (current.attendance === "ABSENT") return null;
    if (current.attendance === "NON_VERIFIE") {
      const actor = { id: slot.poll.authorId, role: "ADMIN" } as Actor;
      await this.attendance.save(actor, pollId, { entries: [{ userId, optionId: slot.id, status: "PRESENT", version: current.version, participantVersion }] }, true);
    }
    await this.db.presenceScan.updateMany({ where: { userId, optionId: slot.id, status: "PENDING" }, data: { status: "APPROVED", decidedAt: now } });
    return { session: slot.poll.question, startsAt: slot.startsAt };
  }

  async overview() {
    const scans = await this.db.presenceScan.findMany({
      where: { status: "PENDING" },
      include: { user: { select: { id: true, firstName: true, lastName: true } }, option: { include: slotInclude } },
      orderBy: { scannedAt: "asc" },
      take: 200,
    });
    return {
      code: presenceCode(this.secret()),
      pending: scans.map((scan) => ({
        id: scan.id, userId: scan.userId, optionId: scan.optionId, student: `${scan.user.firstName} ${scan.user.lastName}`, session: scan.option.poll.question,
        group: scan.option.poll.group.name, startsAt: scan.option.startsAt, scannedAt: scan.scannedAt,
      })),
    };
  }

  async decide(actor: Actor, id: string, status: "APPROVED" | "REJECTED") {
    const scan = await this.db.presenceScan.findUnique({ where: { id }, include: { option: { select: { pollId: true } } } });
    if (!scan) throw new NotFoundException("Demande introuvable.");
    if (scan.status !== "PENDING") throw new ConflictException("Cette demande a déjà été traitée.");
    if (status === "APPROVED") await this.markPresent(actor, scan.option.pollId, scan.userId, scan.optionId);
    await this.db.presenceScan.update({ where: { id }, data: { status, decidedAt: new Date(), decidedById: actor.id } });
    return { success: true };
  }

  // Passe par l'enregistrement habituel des présences : mêmes contrôles, historique et calcul des absences.
  private async markPresent(actor: Actor, pollId: string, userId: string, optionId: string) {
    const poll = await this.db.poll.findUniqueOrThrow({ where: { id: pollId }, select: { mandatoryAttendance: true } });
    const row = poll.mandatoryAttendance
      ? await this.db.sessionMark.findUnique({ where: { pollId_userId_optionId: { pollId, userId, optionId } } })
      : await this.db.pollVoteOption.findFirst({ where: { pollId, optionId, vote: { userId } } });
    if (!row) throw new ConflictException("Cet élève n’est plus inscrit à cet horaire.");
    await this.attendance.save(actor, pollId, { entries: [{ userId, optionId, status: "PRESENT", version: row.version }] });
  }
}

@ApiTags("Presence")
@ApiBearerAuth()
@Controller()
export class PresenceController {
  constructor(private presence: PresenceService) {}
  @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post("presence/scan") scan(@CurrentUser() actor: Actor, @Body() dto: PresenceScanDto) {
    return this.presence.scan(actor, dto.code);
  }
  @Admin() @Get("admin/presence") overview() { return this.presence.overview(); }
  @Admin() @Post("admin/presence/:id") decide(@CurrentUser() actor: Actor, @Param("id", ParseUUIDPipe) id: string, @Body() dto: PresenceDecisionDto) {
    return this.presence.decide(actor, id, dto.status);
  }
}
