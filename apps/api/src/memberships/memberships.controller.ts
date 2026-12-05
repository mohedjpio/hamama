import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { IsString, Matches } from 'class-validator';
import { RestaurantRole } from '@prisma/client';
import { MembershipsService } from './memberships.service';
import { InviteStaffDto } from './dto/membership.dto';
import { AuthUser, CurrentUser, RestaurantRoles } from '../common/decorators';
import { RestaurantGuard } from '../common/guards/restaurant.guard';

/** Staff management is owner-only, except the cashier's shift code, which a manager sets too. */
class SetPinDto {
  @IsString()
  @Matches(/^[0-9]{4,8}$/, { message: 'pin must be 4 to 8 digits' })
  pin!: string;
}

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

  /** Who can open a shift, and whether each has a code. Manager and up; names only. */
  @Get('shift-codes')
  @RestaurantRoles(RestaurantRole.MANAGER)
  shiftCodes(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.memberships.shiftCodes(restaurantId);
  }

  /** The cashier's personal shift code. Owner and manager set it; nobody can read it back. */
  @Patch('members/:userId/pin')
  @RestaurantRoles(RestaurantRole.MANAGER)
  setPin(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetPinDto,
  ) {
    return this.memberships.setPin(restaurantId, userId, dto.pin);
  }

  @Delete('members/:userId/pin')
  @RestaurantRoles(RestaurantRole.MANAGER)
  clearPin(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.memberships.clearPin(restaurantId, userId);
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
