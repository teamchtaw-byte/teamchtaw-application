import { Body, ConflictException, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Prisma } from "@prisma/client";
import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";
import { Admin } from "../auth/security";
import { PrismaService } from "../prisma/prisma.module";

export class RoomDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value))
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
}

// Les salles où l'admin travaille. Chaque horaire garde le nom : retirer une salle n'efface pas l'historique.
@ApiTags("Rooms")
@ApiBearerAuth()
@Admin()
@Controller("admin/rooms")
export class RoomsController {
  constructor(private db: PrismaService) {}
  @Get() list() { return this.db.room.findMany({ orderBy: { name: "asc" } }); }
  @Post() async add(@Body() dto: RoomDto) {
    try { return await this.db.room.create({ data: { name: dto.name } }); }
    catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("Cette salle existe déjà.");
      throw error;
    }
  }
  @Delete(":id") async remove(@Param("id", ParseUUIDPipe) id: string) {
    await this.db.room.deleteMany({ where: { id } });
    return { success: true };
  }
}
