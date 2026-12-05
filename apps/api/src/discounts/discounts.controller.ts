import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import { errors } from '../common/errors';
import { DiscountsService } from './discounts.service';
import { CreateDiscountPresetDto, DiscountsQueryDto, UpdateDiscountPresetDto } from './dto/discounts.dto';

/** The shop's discount presets. The till reads them; the manager and the owner write them. */
@Controller('restaurants/:restaurantId/discount-presets')
@UseGuards(RestaurantGuard)
export class DiscountPresetsController {
  constructor(private readonly discounts: DiscountsService) {}

  /** The till's list is the active ones; `?all=1` adds the deactivated for the manager's page. */
  @Get()
  @RestaurantRoles(RestaurantRole.CASHIER)
  list(
    @CurrentMembership() m: MembershipInfo,
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Query('all') all?: string,
  ) {
    const manager = m.role === RestaurantRole.MANAGER || m.role === RestaurantRole.OWNER;
    return this.discounts.listPresets(restaurantId, all === '1' && manager);
  }

  @Post()
  @RestaurantRoles(RestaurantRole.MANAGER)
  create(
    @CurrentMembership() m: MembershipInfo,
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Body() dto: CreateDiscountPresetDto,
  ) {
    return this.discounts.createPreset(restaurantId, dto, m.userId);
  }

  @Patch(':presetId')
  @RestaurantRoles(RestaurantRole.MANAGER)
  update(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Param('presetId', ParseUUIDPipe) presetId: string,
    @Body() dto: UpdateDiscountPresetDto,
  ) {
    return this.discounts.updatePreset(restaurantId, presetId, dto);
  }
}

/** Every discount given, by day. Manager and owner only: it is the money, not the till. */
@Controller('restaurants/:restaurantId/discounts')
@UseGuards(RestaurantGuard)
export class DiscountsReportController {
  constructor(private readonly discounts: DiscountsService) {}

  @Get()
  @RestaurantRoles(RestaurantRole.MANAGER)
  report(
    @Param('restaurantId', ParseUUIDPipe) restaurantId: string,
    @Query() q: DiscountsQueryDto,
  ) {
    for (const d of [q.from, q.to]) {
      if (d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw errors.badRequest('DATE_INVALID', 'from and to must be YYYY-MM-DD');
    }
    return this.discounts.applied(restaurantId, q.from, q.to);
  }
}
