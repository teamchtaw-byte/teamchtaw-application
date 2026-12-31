import { Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Query } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { IsOptional, Matches } from "class-validator";
import { Admin } from "../auth/security";
import { PageDto } from "../common/query.dto";
import { PrismaService } from "../prisma/prisma.module";
import { PaymentsService } from "./payments";
import { slotCode } from "./presence.rules";

export class SessionHistoryDto extends PageDto {
  @IsOptional()
  @Matches(/^[1-9]\d{3}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  date?: string;
}

// Une journée à l'heure de Tunis (UTC+1, sans heure d'été).
function tunisDay(date: string) {
  const start = new Date(`${date}T00:00:00+01:00`);
  return { gte: start, lt: new Date(start.getTime() + 86400000) };
}

const select = {
  id: true, label: true, startsAt: true, room: true,
  poll: { select: { id: true, question: true, status: true, archivedAt: true, mandatoryAttendance: true, group: { select: { name: true } } } },
  selections: { select: { attendance: true, addedByScan: true, vote: { select: { userId: true } } } },
  marks: { select: { userId: true, attendance: true, participant: { select: { included: true } } } },
} satisfies Prisma.PollOptionSelect;
type Slot = Prisma.PollOptionGetPayload<{ select: typeof select }>;

// Présence de chaque élève d'un horaire : la marque fait foi pour les séances obligatoires.
function attendanceOf(slot: Slot) {
  const rows = new Map(slot.selections.map((s) => [s.vote.userId, { voted: !s.addedByScan, attendance: slot.poll.mandatoryAttendance ? "NON_VERIFIE" : s.attendance }]));
  if (slot.poll.mandatoryAttendance)
    for (const mark of slot.marks) {
      const row = rows.get(mark.userId);
      if (row && mark.participant.included) row.attendance = mark.attendance;
    }
  return rows;
}

function present(slot: Slot) {
  const rows = [...attendanceOf(slot).values()];
  return {
    optionId: slot.id, pollId: slot.poll.id, title: slot.poll.question, group: slot.poll.group.name, label: slot.label, room: slot.room,
    startsAt: slot.startsAt,
    state: slot.poll.archivedAt ? "DELETED" : slot.poll.status === "CANCELLED" ? "CANCELLED" : "ACTIVE",
    voted: rows.filter((row) => row.voted).length,
    present: rows.filter((row) => row.attendance === "PRESENT").length,
  };
}

// Les séances vues par l'admin : celles du jour, l'historique, et le détail avec les deux QR.
@Injectable()
export class SessionBoardService {
  constructor(private db: PrismaService, private config: ConfigService, private payments: PaymentsService) {}

  async today() {
    const zone = this.config.get<string>("NOTIFICATION_TIMEZONE", "Africa/Tunis");
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: zone, dateStyle: "short" });
    const now = new Date();
    const slots = await this.db.pollOption.findMany({
      where: {
        startsAt: { gte: new Date(now.getTime() - 36 * 3600000), lte: new Date(now.getTime() + 36 * 3600000) },
        poll: { type: "SESSION", status: { not: "CANCELLED" }, archivedAt: null },
      },
      select, orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    });
    return { items: slots.filter((slot) => day.format(slot.startsAt!) === day.format(now)).map(present) };
  }

  async history(query: SessionHistoryDto) {
    const slots = await this.db.pollOption.findMany({
      where: { poll: { type: "SESSION" }, ...(query.date ? { startsAt: tunisDay(query.date) } : {}) },
      select, orderBy: [{ startsAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      take: query.limit + 1,
      ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
    });
    return { items: slots.slice(0, query.limit).map(present), nextCursor: slots.length > query.limit ? slots[query.limit - 1]!.id : null };
  }

  async detail(optionId: string) {
    const slot = await this.db.pollOption.findFirst({ where: { id: optionId, poll: { type: "SESSION" } }, select });
    if (!slot) throw new NotFoundException("Séance introuvable.");
    const [scans, payments] = await Promise.all([
      this.db.presenceScan.findMany({ where: { optionId, status: "PENDING" }, select: { id: true, userId: true } }),
      this.db.payment.findMany({ where: { optionId, kind: "SESSION", status: { not: "REJECTED" } }, select: { id: true, userId: true, amount: true, status: true } }),
    ]);
    const rows = attendanceOf(slot);
    // Aussi ceux qui ont scanné ou payé sans avoir voté, en attente d'accord.
    const ids = [...new Set([...rows.keys(), ...scans.map((s) => s.userId), ...payments.map((p) => p.userId)])];
    const users = await this.db.user.findMany({
      where: { id: { in: ids }, role: "USER" }, select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
    });
    const students = [];
    // Un élève à la fois : le détail des paiements se calcule sur toutes ses séances.
    for (const user of users) {
      const item = (await this.payments.ledger(user.id)).items.find((entry) => entry.optionId === optionId);
      const pending = payments.find((p) => p.userId === user.id && p.status === "PENDING");
      students.push({
        userId: user.id, name: `${user.firstName} ${user.lastName}`,
        voted: rows.get(user.id)?.voted ?? false,
        attendance: rows.get(user.id)?.attendance ?? "NON_VERIFIE",
        scanId: scans.find((s) => s.userId === user.id)?.id ?? null,
        payment: item ? (item.paid ? "PAID" : "UNPAID") : "NONE",
        received: item?.received ?? 0,
        pending: pending ? { id: pending.id, amount: pending.amount } : null,
      });
    }
    const info = present(slot);
    const secret = this.config.getOrThrow<string>("JWT_ACCESS_SECRET");
    return {
      ...info,
      codes: info.state === "ACTIVE" ? { presence: slotCode(secret, "presence", optionId), payment: slotCode(secret, "payment", optionId) } : null,
      students,
    };
  }
}

@ApiTags("Session board")
@ApiBearerAuth()
@Admin()
@Controller("admin/sessions")
export class SessionBoardController {
  constructor(private board: SessionBoardService) {}
  @Get("today") today() { return this.board.today(); }
  @Get() history(@Query() query: SessionHistoryDto) { return this.board.history(query); }
  @Get(":optionId") detail(@Param("optionId", ParseUUIDPipe) optionId: string) { return this.board.detail(optionId); }
}
