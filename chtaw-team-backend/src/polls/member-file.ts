import { Body, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { IsBoolean, IsInt, IsOptional, Max, Min } from "class-validator";
import { Admin, CurrentUser } from "../auth/security";
import { Actor } from "../common/access";
import { accountSelect } from "../common/presenters";
import { PrismaService } from "../prisma/prisma.module";
import { PaymentsService } from "./payments";
import { ACCESS_FEE } from "./payment.rules";

export class SettlementDto {
  @IsOptional() @IsBoolean() paid?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) amount?: number;
}

// Fiche d'un élève pour l'admin : coordonnées, séances affectées, présence et paiement de chacune.
@Injectable()
export class MemberFileService {
  constructor(private db: PrismaService, private payments: PaymentsService) {}

  async file(userId: string) {
    const user = await this.db.user.findFirst({ where: { id: userId, role: "USER" }, select: accountSelect });
    if (!user) throw new NotFoundException("Membre introuvable.");
    const [polls, ledger] = await Promise.all([
      this.db.poll.findMany({
        where: {
          type: "SESSION", status: { not: "CANCELLED" },
          OR: [{ votes: { some: { userId, options: { some: {} } } } }, { participants: { some: { userId, included: true } } }],
        },
        select: {
          id: true, question: true, mandatoryAttendance: true, createdAt: true,
          group: { select: { name: true } },
          options: { select: { id: true, label: true, startsAt: true, endsAt: true, room: true } },
          votes: { where: { userId }, select: { options: { select: { optionId: true, attendance: true, version: true } } } },
          participants: { where: { userId }, select: { version: true, included: true, marks: { select: { optionId: true, attendance: true, version: true } } } },
        },
      }),
      this.payments.ledger(userId),
    ]);
    const paid = new Map(ledger.items.map((item) => [item.optionId, item.paid]));
    const received = new Map(ledger.items.map((item) => [item.optionId, item.received]));
    const now = new Date();
    const sessions = polls.flatMap((poll) => {
      const participant = poll.participants[0];
      return (poll.votes[0]?.options ?? []).flatMap((selection) => {
        const option = poll.options.find((item) => item.id === selection.optionId);
        if (!option) return [];
        const mark = participant?.marks.find((item) => item.optionId === option.id);
        return [{
          pollId: poll.id, optionId: option.id, title: poll.question, group: poll.group.name, label: option.label, room: option.room,
          startsAt: option.startsAt, endsAt: option.endsAt,
          attendance: poll.mandatoryAttendance ? mark?.attendance ?? "NON_VERIFIE" : selection.attendance,
          version: poll.mandatoryAttendance ? mark?.version ?? 0 : selection.version,
          participantVersion: poll.mandatoryAttendance ? participant?.version ?? 0 : undefined,
          // Le pointage n'est possible qu'à partir de l'heure de début.
          canMark: !!option.startsAt && option.startsAt <= now && (!poll.mandatoryAttendance || !!participant?.included),
          payment: paid.has(option.id) ? (paid.get(option.id) ? "PAID" : "UNPAID") : "NONE",
          amount: received.get(option.id) ?? 0,
        }];
      });
    }).sort((a, b) => (b.startsAt?.getTime() ?? 0) - (a.startsAt?.getTime() ?? 0));
    const access = { fee: ACCESS_FEE, paid: ledger.total("ACCESS", "APPROVED") >= ACCESS_FEE };
    return { user, access, sessions, totals: { paid: ledger.paid, unpaid: ledger.unpaid, due: ledger.due, received: ledger.received + ledger.credit, credit: ledger.credit } };
  }
}

@ApiTags("Member file")
@ApiBearerAuth()
@Admin()
@Controller("admin/members")
export class MemberFileController {
  constructor(private members: MemberFileService, private payments: PaymentsService) {}
  @Get(":id") file(@Param("id", ParseUUIDPipe) id: string) { return this.members.file(id); }
  @Post(":id/access") access(@CurrentUser() actor: Actor, @Param("id", ParseUUIDPipe) id: string) {
    return this.payments.confirmAccess(actor, id);
  }
  @Put(":id/sessions/:optionId/payment") settle(
    @CurrentUser() actor: Actor, @Param("id", ParseUUIDPipe) id: string,
    @Param("optionId", ParseUUIDPipe) optionId: string, @Body() dto: SettlementDto,
  ) { return this.payments.settle(actor, id, optionId, dto); }
}
