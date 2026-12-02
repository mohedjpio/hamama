import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { IpRateLimitGuard } from '../common/rate-limit/ip-rate-limit.guard';
import { InvitesService } from './invites.service';
import { AcceptInviteDto, ClaimInviteDto, InviteTokenQueryDto } from './dto/membership.dto';
import { AuthUser, CurrentUser, Public } from '../common/decorators';

/** Invite acceptance. The 256-bit emailed token is the credential; only its hash is stored. */
@Controller('invites')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Public()
  @UseGuards(IpRateLimitGuard)
  @Get('preview')
  preview(@Query() q: InviteTokenQueryDto) {
    return this.invites.preview(q.token ?? '');
  }

  /** New user: sets name + password, the email is verified by the invite itself. */
  @Public()
  @UseGuards(IpRateLimitGuard)
  @Post('accept')
  @HttpCode(201)
  accept(@Body() dto: AcceptInviteDto) {
    return this.invites.accept(dto);
  }

  /** Existing account: logged in as the invited email, joins the team. */
  @Post('claim')
  @HttpCode(201)
  claim(@CurrentUser() user: AuthUser, @Body() dto: ClaimInviteDto) {
    return this.invites.claim(user.id, dto.token);
  }
}
