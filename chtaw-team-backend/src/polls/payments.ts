import { BadRequestException, Body, ConflictException, Controller, Get, HttpException, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsInt, IsString, Max, MaxLength, Min } from "class-validator";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Admin, CurrentUser } from "../auth/security";
import { Actor } from "../common/access";
import { PrismaService } from "../prisma/prisma.module";
import { PresenceService } from "./presence";
import { ACCESS_FEE, allocate, Billable, priceAt } from "./payment.rules";

export class DeclarePaymentDto {
  @IsString() @MaxLength(64) code!: string;
  @IsIn(["SESSION", "ACCESS"]) kind!: "SESSION" | "ACCESS";
  @IsInt() @Min(1) @Max(10_000_000) amount!: number;
}
export class PaymentScanDto {
  @IsString() @MaxLength(64) code!: string;
}
export class PaymentDecisionDto {
  @IsIn(["APPROVED", "REJECTED"]) status!: "APPROVED" | "REJECTED";
}
export class SessionPriceDto {
  @IsInt() @Min(1) @Max(1_000_000) amount!: number;
}

@Injectable()
export class PaymentsService {
  constructor(private db: PrismaService, private config: ConfigService, private presence: PresenceService) {}

  // Code du QR de paiement, montré par l'admin : distinct de celui de présence.
  private code() {
    return createHmac("sha256", this.config.getOrThrow<string>("JWT_ACCESS_SECRET")).update("payment-qr:v1").digest("base64url").slice(0, 32);
  }
  private prices() { return this.db.sessionPrice.findMany({ orderBy: { validFrom: "asc" } }); }

  // Sont à payer les séances où l'élève était présent, plus celles que l'admin a réglées à la main.
  private async billable(userId: string): Promise<(Billable & { optionId: string })[]> {
    const options = await this.db.pollOption.findMany({
      where: {
        poll: { type: "SESSION", status: { not: "CANCELLED" } },
        OR: [
          { selections: { some: { attendance: "PRESENT", vote: { userId } } } },
          { marks: { some: { attendance: "PRESENT", userId, participant: { included: true } } } },
          { settlements: { some: { userId } } },
        ],
      },
      select: { id: true, startsAt: true, poll: { select: { createdAt: true } }, settlements: { where: { userId } } },
    });
    return options.map((option) => ({ optionId: option.id, date: option.startsAt ?? option.poll.createdAt, settled: option.settlements[0]?.paid, amount: option.settlements[0]?.amount, decidedAt: option.settlements[0]?.decidedAt }));
  }

  // Détail par séance et total, pour la fiche d'un élève.
  async ledger(userId: string) {
    const [billable, prices, payments] = await Promise.all([
      this.billable(userId),
      this.prices(),
      this.db.payment.findMany({ where: { userId, status: { not: "REJECTED" } } }),
    ]);
    const total = (kind: "SESSION" | "ACCESS", status: "PENDING" | "APPROVED") =>
      payments.filter((p) => p.kind === kind && p.status === status).reduce((sum, p) => sum + p.amount, 0);
    const money = payments.filter((p) => p.kind === "SESSION" && p.status === "APPROVED")
      .map((p) => ({ amount: p.amount, at: p.decidedAt ?? p.createdAt }))
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    return { ...allocate(billable, prices, money), prices, total };
  }

  // Soit « payé / non payé », soit la somme reçue : la séance est payée quand elle couvre le prix.
  async settle(actor: Actor, userId: string, optionId: string, choice: { paid?: boolean; amount?: number }) {
    if ((choice.paid === undefined) === (choice.amount === undefined)) throw new BadRequestException("Indiquez le statut ou le montant.");
    const option = await this.db.pollOption.findFirst({
      where: { id: optionId, poll: { type: "SESSION" }, OR: [{ selections: { some: { vote: { userId } } } }, { marks: { some: { userId } } }] },
      select: { id: true, startsAt: true, poll: { select: { createdAt: true } } },
    });
    if (!option) throw new NotFoundException("Cet élève n’est pas inscrit à cette séance.");
    let { paid } = choice;
    const amount = choice.amount ?? null;
    if (amount !== null) {
      const price = priceAt(await this.prices(), option.startsAt ?? option.poll.createdAt);
      paid = price === null ? amount > 0 : amount >= price;
    }
    await this.db.sessionSettlement.upsert({
      where: { userId_optionId: { userId, optionId } },
      create: { userId, optionId, paid: !!paid, amount, decidedById: actor.id },
      update: { paid: !!paid, amount, decidedById: actor.id, decidedAt: new Date() },
    });
    return { success: true };
  }

  async summary(actor: Actor) {
    const { paid, unpaid, due, prices, total } = await this.ledger(actor.id);
    const access = total("ACCESS", "APPROVED");
    return {
      sessions: { paid, unpaid, due, pending: total("SESSION", "PENDING"), price: priceAt(prices, new Date()) },
      access: { fee: ACCESS_FEE, paid: access >= ACCESS_FEE, remaining: Math.max(0, ACCESS_FEE - access), pending: total("ACCESS", "PENDING") },
    };
  }

  private assertScan(actor: Actor, code: string) {
    if (actor.role !== "USER") throw new BadRequestException("Le paiement est réservé aux élèves.");
    const expected = Buffer.from(this.code()), given = Buffer.from(code);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new BadRequestException("QR code non reconnu.");
  }

  // Ce que voit l'élève après le scan : sa présence du jour, puis chaque séance à payer.
  async scan(actor: Actor, code: string) {
    this.assertScan(actor, code);
    // Un pointage impossible (séance clôturée, modifiée entre-temps) ne doit pas bloquer le paiement.
    const presence = await this.presence.attendByPayment(actor.id).catch((error) => {
      if (error instanceof HttpException) return null;
      throw error;
    });
    const owed = (await this.ledger(actor.id)).items.filter((item) => item.owed > 0);
    const options = await this.db.pollOption.findMany({
      where: { id: { in: owed.map((item) => item.optionId) } },
      select: { id: true, poll: { select: { question: true } } },
    });
    const titles = new Map(options.map((option) => [option.id, option.poll.question]));
    return {
      ...(await this.summary(actor)), presence,
      unpaid: owed.map((item) => ({ optionId: item.optionId, title: titles.get(item.optionId) ?? "Séance", date: item.date, amount: item.owed })),
    };
  }

  async declare(actor: Actor, dto: DeclarePaymentDto) {
    this.assertScan(actor, dto.code);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${actor.id}::uuid FOR UPDATE`;
      if (await tx.payment.findFirst({ where: { userId: actor.id, kind: dto.kind, status: "PENDING" } }))
        throw new ConflictException("Un paiement attend déjà l’accord de l’admin.");
      await tx.payment.create({ data: { userId: actor.id, kind: dto.kind, amount: dto.amount } });
    });
    return this.summary(actor);
  }

  async overview() {
    const [prices, pending] = await Promise.all([
      this.prices(),
      this.db.payment.findMany({ where: { status: "PENDING" }, include: { user: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: "asc" }, take: 200 }),
    ]);
    return {
      code: this.code(), price: priceAt(prices, new Date()),
      pending: pending.map((p) => ({ id: p.id, student: `${p.user.firstName} ${p.user.lastName}`, kind: p.kind, amount: p.amount, createdAt: p.createdAt })),
    };
  }

  async decide(actor: Actor, id: string, status: "APPROVED" | "REJECTED") {
    const changed = await this.db.payment.updateMany({ where: { id, status: "PENDING" }, data: { status, decidedAt: new Date(), decidedById: actor.id } });
    if (!changed.count) {
      if (!(await this.db.payment.findUnique({ where: { id } }))) throw new NotFoundException("Paiement introuvable.");
      throw new ConflictException("Ce paiement a déjà été traité.");
    }
    return { success: true };
  }

  async setPrice(amount: number) {
    await this.db.sessionPrice.create({ data: { amount } });
    return { price: amount };
  }
}

@ApiTags("Payments")
@ApiBearerAuth()
@Controller()
export class PaymentsController {
  constructor(private payments: PaymentsService) {}
  @Get("payments/me") summary(@CurrentUser() actor: Actor) { return this.payments.summary(actor); }
  @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post("payments/scan") scan(@CurrentUser() actor: Actor, @Body() dto: PaymentScanDto) {
    return this.payments.scan(actor, dto.code);
  }
  @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post("payments") declare(@CurrentUser() actor: Actor, @Body() dto: DeclarePaymentDto) {
    return this.payments.declare(actor, dto);
  }
  @Admin() @Get("admin/payments") overview() { return this.payments.overview(); }
  @Admin() @Post("admin/payments/:id") decide(@CurrentUser() actor: Actor, @Param("id", ParseUUIDPipe) id: string, @Body() dto: PaymentDecisionDto) {
    return this.payments.decide(actor, id, dto.status);
  }
  @Admin() @Put("admin/session-price") price(@Body() dto: SessionPriceDto) { return this.payments.setPrice(dto.amount); }
}
