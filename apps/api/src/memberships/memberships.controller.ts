import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { MembershipsService } from './memberships.service';
import { InviteStaffDto } from './dto/membership.dto';
import { AuthUser, CurrentUser, RestaurantRoles } from '../common/decorators';
import { RestaurantGuard } from '../common/guards/restaurant.guard';

/** Staff management is owner-only (enforced here, not only in the UI). */
@Controller('restaurants/:restaurantId/staff')
@UseGuards(RestaurantGuard)
@RestaurantRoles(RestaurantRole.OWNER)
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  /** Members (with active flag), pending invites and whether the plan allows staff. */
  @Get()
  overview(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.memberships.overview(restaurantId);
  }

  @Post('invites')
  invite(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: InviteStaffDto,
  ) {
    return this.memberships.invite(restaurantId, user.id, dto);
  }

  @Delete('invites/:inviteId')
  @HttpCode(204)
  async revokeInvite(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ): Promise<void> {
    await this.memberships.revokeInvite(restaurantId, inviteId);
  }

  @Delete('members/:userId')
  @HttpCode(204)
  async remove(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    await this.memberships.remove(restaurantId, userId);
  }
}
