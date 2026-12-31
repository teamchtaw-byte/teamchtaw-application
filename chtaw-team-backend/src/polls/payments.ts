import { BadRequestException, Body, ConflictException, Controller, Get, HttpException, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsInt, IsString, Max, MaxLength, Min } from "class-validator";
import { Admin, CurrentUser } from "../auth/security";
import { Actor } from "../common/access";
import { PrismaService } from "../prisma/prisma.module";
import { PresenceService } from "./presence";
import { ACCESS_FEE, allocate, Billable, priceAt } from "./payment.rules";

export class DeclarePaymentDto {
  @IsString() @MaxLength(80) code!: string;
  @IsIn(["SESSION", "ACCESS"]) kind!: "SESSION" | "ACCESS";
  @IsInt() @Min(1) @Max(10_000_000) amount!: number;
}
export class PaymentScanDto {
  @IsString() @MaxLength(80) code!: string;
}
export class PaymentDecisionDto {
  @IsIn(["APPROVED", "REJECTED"]) status!: "APPROVED" | "REJECTED";
}
export class SessionPriceDto {
  @IsInt() @Min(1) @Max(1_000_000) amount!: number;
}

@Injectable()
export class PaymentsService {
  constructor(private db: PrismaService, private presence: PresenceService) {}

  private prices() { return this.db.sessionPrice.findMany({ orderBy: { validFrom: "asc" } }); }

  // Sont à payer les séances où l'élève était présent, plus celles réglées à la main ou payées avec leur QR.
  private async billable(userId: string, scanned?: string): Promise<(Billable & { optionId: string })[]> {
    const options = await this.db.pollOption.findMany({
      where: {
        poll: { type: "SESSION", status: { not: "CANCELLED" } },
        OR: [
          { selections: { some: { attendance: "PRESENT", vote: { userId } } } },
          { marks: { some: { attendance: "PRESENT", userId, participant: { included: true } } } },
          { settlements: { some: { userId } } },
          { payments: { some: { userId, kind: "SESSION", status: "APPROVED" } } },
          ...(scanned ? [{ id: scanned }] : []),
        ],
      },
      select: { id: true, startsAt: true, poll: { select: { createdAt: true } }, settlements: { where: { userId } } },
    });
    return options.map((option) => ({ optionId: option.id, date: option.startsAt ?? option.poll.createdAt, settled: option.settlements[0]?.paid, amount: option.settlements[0]?.amount, decidedAt: option.settlements[0]?.decidedAt }));
  }

  // Détail par séance et total, pour la fiche d'un élève.
  async ledger(userId: string, scanned?: string) {
    const [billable, prices, payments] = await Promise.all([
      this.billable(userId, scanned),
      this.prices(),
      this.db.payment.findMany({ where: { userId, status: { not: "REJECTED" } } }),
    ]);
    const total = (kind: "SESSION" | "ACCESS", status: "PENDING" | "APPROVED") =>
      payments.filter((p) => p.kind === kind && p.status === status).reduce((sum, p) => sum + p.amount, 0);
    const money = payments.filter((p) => p.kind === "SESSION" && p.status === "APPROVED")
      .map((p) => ({ amount: p.amount, at: p.decidedAt ?? p.createdAt, optionId: p.optionId ?? undefined }))
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    return { ...allocate(billable, prices, money), prices, total, payments };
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

  // Abonnement de 5 DT encaissé par l'admin, sans déclaration de l'élève.
  async confirmAccess(actor: Actor, userId: string) {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId}::uuid FOR UPDATE`;
      if (!(await tx.user.findFirst({ where: { id: userId, role: "USER" }, select: { id: true } })))
        throw new NotFoundException("Membre introuvable.");
      const { _sum } = await tx.payment.aggregate({ where: { userId, kind: "ACCESS", status: "APPROVED" }, _sum: { amount: true } });
      const remaining = ACCESS_FEE - (_sum.amount ?? 0);
      if (remaining <= 0) throw new ConflictException("L’abonnement est déjà payé.");
      const decision = { decidedAt: new Date(), decidedById: actor.id };
      // Une déclaration encore en attente est remplacée par cette confirmation.
      await tx.payment.updateMany({ where: { userId, kind: "ACCESS", status: "PENDING" }, data: { status: "REJECTED", ...decision } });
      await tx.payment.create({ data: { userId, kind: "ACCESS", amount: remaining, status: "APPROVED", ...decision } });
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

  private slot(actor: Actor, code: string) {
    if (actor.role !== "USER") throw new BadRequestException("Le paiement est réservé aux élèves.");
    return this.presence.scannedSlot("payment", code);
  }

  // Ce que voit l'élève après le scan : sa présence, puis ce qui reste à payer pour cette séance.
  async scan(actor: Actor, code: string) {
    const slot = await this.slot(actor, code);
    // Un pointage impossible (modifié entre-temps) ne doit pas bloquer le paiement.
    const presence = await this.presence.attendByPayment(actor.id, slot.id).catch((error) => {
      if (error instanceof HttpException) return null;
      throw error;
    });
    const ledger = await this.ledger(actor.id, slot.id);
    const item = ledger.items.find((entry) => entry.optionId === slot.id)!;
    const pending = ledger.payments.filter((p) => p.optionId === slot.id && p.kind === "SESSION" && p.status === "PENDING")
      .reduce((sum, p) => sum + p.amount, 0);
    return {
      ...(await this.summary(actor)), presence,
      session: {
        optionId: slot.id, title: slot.poll.question, date: item.date, price: priceAt(ledger.prices, item.date),
        due: item.owed, paid: item.paid, pending,
      },
    };
  }

  async declare(actor: Actor, dto: DeclarePaymentDto) {
    const slot = await this.slot(actor, dto.code);
    const optionId = dto.kind === "SESSION" ? slot.id : null;
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id=${actor.id}::uuid FOR UPDATE`;
      if (await tx.payment.findFirst({ where: { userId: actor.id, kind: dto.kind, status: "PENDING", optionId } }))
        throw new ConflictException("Un paiement attend déjà l’accord de l’admin.");
      await tx.payment.create({ data: { userId: actor.id, kind: dto.kind, amount: dto.amount, optionId } });
    });
    return this.summary(actor);
  }

  async overview() {
    const [prices, pending] = await Promise.all([
      this.prices(),
      this.db.payment.findMany({
        where: { status: "PENDING" },
        include: { user: { select: { firstName: true, lastName: true } }, option: { select: { startsAt: true, poll: { select: { question: true } } } } },
        orderBy: { createdAt: "asc" }, take: 200,
      }),
    ]);
    return {
      price: priceAt(prices, new Date()),
      pending: pending.map((p) => ({
        id: p.id, student: `${p.user.firstName} ${p.user.lastName}`, kind: p.kind, amount: p.amount, createdAt: p.createdAt,
        session: p.option?.poll.question ?? null, startsAt: p.option?.startsAt ?? null,
      })),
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
