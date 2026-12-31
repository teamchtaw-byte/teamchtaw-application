import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsString, MaxLength } from "class-validator";
import { Admin, CurrentUser } from "../auth/security";
import { Actor } from "../common/access";
import { PrismaService } from "../prisma/prisma.module";
import { AttendanceService } from "./attendance.service";
import { QrKind, readSlotCode } from "./presence.rules";
import { synchronizeSessionCalendar } from "./session-calendar";

export class PresenceScanDto {
  @IsString() @MaxLength(80) code!: string;
}
export class PresenceDecisionDto {
  @IsIn(["APPROVED", "REJECTED"]) status!: "APPROVED" | "REJECTED";
}
const slotInclude = { poll: { select: { id: true, question: true, status: true, archivedAt: true, authorId: true, mandatoryAttendance: true, group: { select: { name: true } } } } } as const;

@Injectable()
export class PresenceService {
  constructor(private db: PrismaService, private config: ConfigService, private attendance: AttendanceService) {}

  // La séance d'un QR scanné, quelle que soit son heure.
  async scannedSlot(kind: QrKind, code: string) {
    const optionId = readSlotCode(this.config.getOrThrow<string>("JWT_ACCESS_SECRET"), kind, code);
    if (!optionId) throw new BadRequestException("QR code non reconnu.");
    const slot = await this.db.pollOption.findFirst({ where: { id: optionId, poll: { type: "SESSION" } }, include: slotInclude });
    if (!slot || slot.poll.status === "CANCELLED" || slot.poll.archivedAt) throw new NotFoundException("Cette séance a été annulée ou supprimée.");
    return slot;
  }

  // Accepté même sans vote, avant ou après la séance ; l'admin donne ensuite son accord.
  async scan(actor: Actor, code: string) {
    if (actor.role !== "USER") throw new BadRequestException("Le scan de présence est réservé aux élèves.");
    const slot = await this.scannedSlot("presence", code);
    const scan = await this.db.presenceScan.upsert({
      where: { userId_optionId: { userId: actor.id, optionId: slot.id } },
      create: { userId: actor.id, optionId: slot.id },
      update: {},
    });
    return { status: scan.status, session: slot.poll.question, group: slot.poll.group.name, startsAt: slot.startsAt };
  }

  // Scan du QR de paiement : l'élève est sur place, il passe « présent » sans attendre l'admin.
  async attendByPayment(userId: string, optionId: string) {
    const slot = await this.db.pollOption.findUniqueOrThrow({ where: { id: optionId }, include: slotInclude });
    const pollId = slot.poll.id, key = { pollId, userId, optionId };
    // Un « absent » ou un retrait posé par l'admin n'est pas écrasé par un scan.
    if (slot.poll.mandatoryAttendance) {
      const person = await this.db.sessionParticipant.findUnique({ where: { pollId_userId: { pollId, userId } } });
      if (person && !person.included) return null;
      if ((await this.db.sessionMark.findUnique({ where: { pollId_userId_optionId: key } }))?.attendance === "ABSENT") return null;
    } else if ((await this.db.pollVoteOption.findFirst({ where: { pollId, optionId, vote: { userId } } }))?.attendance === "ABSENT") return null;
    await this.markPresent({ id: slot.poll.authorId, role: "ADMIN" } as Actor, pollId, userId, optionId);
    await this.db.presenceScan.updateMany({ where: { userId, optionId, status: "PENDING" }, data: { status: "APPROVED", decidedAt: new Date() } });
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

  // Inscrit d'abord l'élève qui n'avait pas voté, puis passe par l'enregistrement habituel des présences.
  private async markPresent(actor: Actor, pollId: string, userId: string, optionId: string) {
    const mandatory = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Poll" WHERE id=${pollId}::uuid FOR UPDATE`;
      const poll = await tx.poll.findUniqueOrThrow({ where: { id: pollId }, select: { mandatoryAttendance: true } });
      const vote = await tx.pollVote.upsert({ where: { pollId_userId: { pollId, userId } }, create: { pollId, userId }, update: {} });
      if (!(await tx.pollVoteOption.findUnique({ where: { voteId_optionId: { voteId: vote.id, optionId } } })))
        await tx.pollVoteOption.create({ data: { voteId: vote.id, optionId, pollId, addedByScan: true } });
      if (poll.mandatoryAttendance)
        await tx.sessionParticipant.upsert({ where: { pollId_userId: { pollId, userId } }, create: { pollId, userId }, update: { included: true } });
      await synchronizeSessionCalendar(tx, pollId);
      return poll.mandatoryAttendance;
    });
    const row = mandatory
      ? await this.db.sessionMark.findUnique({ where: { pollId_userId_optionId: { pollId, userId, optionId } } })
      : await this.db.pollVoteOption.findFirst({ where: { pollId, optionId, vote: { userId } } });
    if (row?.attendance === "PRESENT") return;
    const person = mandatory ? await this.db.sessionParticipant.findUniqueOrThrow({ where: { pollId_userId: { pollId, userId } } }) : null;
    // Un scan est accepté quelle que soit l'heure de la séance.
    await this.attendance.save(actor, pollId, { entries: [{ userId, optionId, status: "PRESENT", version: row?.version ?? 0, participantVersion: person?.version }] }, true);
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
