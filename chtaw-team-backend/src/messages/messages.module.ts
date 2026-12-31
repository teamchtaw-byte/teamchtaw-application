import {
  Body,
  Controller,
  Delete,
  NotFoundException,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  BadRequestException,
  Optional,
  ForbiddenException,
} from "@nestjs/common";
import { ApiBearerAuth, ApiProperty, ApiTags } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";
import { PrismaService } from "../prisma/prisma.module";
import { AccessService, Actor, administrationOwner } from "../common/access";
import { DomainEvents } from "../common/events";
import { presentMessage, messageInclude } from "../common/presenters";
import { PageDto } from "../common/query.dto";
import { Admin, CurrentUser } from "../auth/security";
import { MediaCleanupService, ThumbnailsModule } from "../uploads/thumbnails.module";
export class SendMessageDto {
  @ApiProperty({ maxLength: 4000 })
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  text!: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID("4", { each: true })
  mentionIds?: string[];
}
export class MessageReportDto { @IsString() @MinLength(5) @MaxLength(500) reason!: string; }
@Injectable()
export class MessagesService {
  constructor(
    private db: PrismaService,
    private access: AccessService,
    private events: DomainEvents,
    @Optional() private mediaCleanup?: MediaCleanupService,
  ) {}
  report(actor: Actor, groupId: string, messageId: string, reason: string) {
    return this.db.$transaction(async tx => {
      await this.access.group(tx, actor, groupId);
      if (!await tx.message.findFirst({ where: { id: messageId, groupId } })) throw new NotFoundException("Message introuvable.");
      if (await tx.moderationReport.findFirst({ where: { reporterId: actor.id, messageId, status: "OPEN" } })) return { success: true };
      await tx.moderationReport.create({ data: { reporterId: actor.id, messageId, reason } });
      return { success: true };
    });
  }
  history(actor: Actor, groupId: string, query: PageDto) {
    return this.db.$transaction(async (tx) => {
      await this.access.group(tx, actor, groupId);
      if (query.cursor && !(await tx.message.findFirst({ where: { id: query.cursor, groupId } })))
        throw new BadRequestException("Curseur invalide pour ce groupe.");
      const items = await tx.message.findMany({
        include: messageInclude,
        where: { groupId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: query.limit + 1,
        ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
      });
      return {
        items: items.slice(0, query.limit).map(presentMessage),
        nextCursor: items.length > query.limit ? items[query.limit - 1]?.id : null,
      };
    });
  }
  // Les lectures de l'admin ne sont pas enregistrées : la liste sert à voir les membres.
  async seen(actor: Actor, groupId: string) {
    await this.db.$transaction(async (tx) => {
      await this.access.group(tx, actor, groupId);
      if (actor.role === "ADMIN") return;
      await tx.groupView.upsert({
        where: { groupId_userId: { groupId, userId: actor.id } },
        create: { groupId, userId: actor.id },
        update: { seenAt: new Date() },
      });
    });
    return { success: true };
  }
  views(actor: Actor, groupId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await this.access.group(tx, actor, groupId);
      const message = await tx.message.findFirst({ where: { id, groupId }, select: { authorId: true, createdAt: true } });
      if (!message) throw new NotFoundException("Message introuvable.");
      const members = await tx.user.findMany({
        where: { id: { not: message.authorId }, role: { not: "ADMIN" }, status: "APPROVED", disabledAt: null, memberships: { some: { groupId } } },
        select: { id: true, firstName: true, lastName: true, groupViews: { where: { groupId }, select: { seenAt: true } } },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }, { id: "asc" }],
      });
      const rows = members.map(({ groupViews, ...member }) => ({ ...member, seen: !!groupViews[0] && groupViews[0].seenAt >= message.createdAt }));
      const list = (seen: boolean) => rows.filter((row) => row.seen === seen).map((row) => ({ id: row.id, name: `${row.firstName} ${row.lastName}` }));
      return { seen: list(true), notSeen: list(false) };
    });
  }
  async remove(actor: Actor, groupId: string, id: string) {
    const deleted = await this.db.$transaction(async (tx) => {
      await this.access.group(tx, actor, groupId);
      const user = await this.access.actor(tx, actor);
      const message = await tx.message.findFirst({ where: { id, groupId } });
      if (!message) throw new NotFoundException("Message introuvable.");
      if (user.role !== "ADMIN" && !(
        (user.role === "USER" || user.role === "COLLABORATOR") && message.authorId === user.id
      )) throw new ForbiddenException("Vous ne pouvez supprimer que vos propres messages.");
      await tx.notification.deleteMany({ where: { entityId: id } });
      await tx.message.delete({ where: { id } });
      return message;
    });
    await this.events.publish({ name: "message:deleted", groupId, payload: { messageId: id } });
    if (deleted.mediaId) this.mediaCleanup?.retire(deleted.mediaId, groupId);
    return { messageId: id };
  }
  async send(actor: Actor, groupId: string, dto: SendMessageDto) {
    const message = await this.db.$transaction(async (tx) => {
      await this.access.group(tx, actor, groupId);
      const mentionIds = dto.mentionIds ?? [];
      if (mentionIds.length) {
        const members = await tx.user.findMany({ where: { id: { in: mentionIds }, status: "APPROVED", disabledAt: null,
          memberships: { some: { groupId } } }, select: { id: true, firstName: true, lastName: true } });
        if (members.length !== mentionIds.length || members.some(member => !dto.text.includes(`@${member.firstName} ${member.lastName}`)))
          throw new BadRequestException("Mention invalide pour ce groupe.");
      }
      return presentMessage(
        await tx.message.create({
          data: { groupId, authorId: administrationOwner(actor), kind: "text", text: dto.text, mentionIds },
          include: messageInclude,
        }),
      );
    });
    await this.events.publish({ name: "message:created", groupId, payload: message });
    return message;
  }
}
@ApiTags("Messages")
@ApiBearerAuth()
@Controller("groups/:groupId/messages")
export class MessagesController {
  constructor(private messages: MessagesService) {}
  @Post(":id/report") report(@CurrentUser() actor: Actor, @Param("groupId", ParseUUIDPipe) groupId: string, @Param("id", ParseUUIDPipe) id: string, @Body() dto: MessageReportDto) { return this.messages.report(actor, groupId, id, dto.reason); }
  @Post("seen") seen(@CurrentUser() actor: Actor, @Param("groupId", ParseUUIDPipe) groupId: string) { return this.messages.seen(actor, groupId); }
  @Admin() @Get(":id/views") views(@CurrentUser() actor: Actor, @Param("groupId", ParseUUIDPipe) groupId: string, @Param("id", ParseUUIDPipe) id: string) { return this.messages.views(actor, groupId, id); }
  @Delete(":id") remove(
    @CurrentUser() actor: Actor,
    @Param("groupId", ParseUUIDPipe) groupId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.messages.remove(actor, groupId, id);
  }
  @Get() history(
    @CurrentUser() actor: Actor,
    @Param("groupId", ParseUUIDPipe) groupId: string,
    @Query() query: PageDto,
  ) {
    return this.messages.history(actor, groupId, query);
  }
  @Post() send(
    @CurrentUser() actor: Actor,
    @Param("groupId", ParseUUIDPipe) groupId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.messages.send(actor, groupId, dto);
  }
}
@Module({
  imports: [ThumbnailsModule],
  controllers: [MessagesController],
  providers: [MessagesService],
  exports: [MessagesService],
})
export class MessagesModule {}
