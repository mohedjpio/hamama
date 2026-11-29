import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards, ParseUUIDPipe } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { MembershipsService } from './memberships.service';
import { AddMemberDto, UpdateMemberRoleDto } from './dto/membership.dto';
import { RestaurantRoles } from '../common/decorators';
import { RestaurantGuard } from '../common/guards/restaurant.guard';

@Controller('restaurants/:restaurantId/members')
@UseGuards(RestaurantGuard)
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get()
  @RestaurantRoles(RestaurantRole.STAFF)
  list(@Param('restaurantId', ParseUUIDPipe) restaurantId: string) {
    return this.memberships.list(restaurantId);
  }

  @Post()
  @RestaurantRoles(RestaurantRole.OWNER)
  add(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.memberships.add(restaurantId, dto);
  }

  @Patch(':userId')
  @RestaurantRoles(RestaurantRole.OWNER)
  updateRole(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.memberships.updateRole(restaurantId, userId, dto);
  }

  @Delete(':userId')
  @HttpCode(204)
  @RestaurantRoles(RestaurantRole.OWNER)
  async remove(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    await this.memberships.remove(restaurantId, userId);
  }
}
