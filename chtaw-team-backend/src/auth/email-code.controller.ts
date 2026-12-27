import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsString, Matches } from "class-validator";
import { Actor } from "../common/access";
import { AllowUnapproved, CurrentUser } from "./security";
import { EmailCodeService } from "./email-code.service";

export class VerifyEmailCodeDto {
  @IsString() @Matches(/^\d{6}$/, { message: "Saisissez les 6 chiffres du code." })
  code!: string;
}

@ApiTags("Auth")
@ApiBearerAuth()
@Controller("auth/email-code")
export class EmailCodeController {
  constructor(private codes: EmailCodeService) {}
  @AllowUnapproved() @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post("send") @HttpCode(200)
  send(@CurrentUser() actor: Actor) { return this.codes.send(actor); }
  @AllowUnapproved() @Throttle({ default: { limit: 10, ttl: 60000 } }) @Post("verify") @HttpCode(200)
  verify(@CurrentUser() actor: Actor, @Body() dto: VerifyEmailCodeDto) { return this.codes.verify(actor, dto.code); }
}
