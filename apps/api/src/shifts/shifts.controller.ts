import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { ShiftsService } from './shifts.service';
import { CloseShiftDto, OpenShiftDto } from './dto/shifts.dto';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';

/**
 * Cashier shifts. The cashier opens and closes his own shift; the log and any
 * shift's details are for the manager and up. The role guards are the same
 * hierarchy the rest of the dashboard uses (CASHIER < MANAGER < OWNER).
 */
@Controller('restaurants/:restaurantId/shifts')
@UseGuards(RestaurantGuard)
export class ShiftsController {
  constructor(private readonly shifts: ShiftsService) {}

  /** The shift open on this till (or this cashier's), or null. Cashier and up. */
  @Get('current')
  @RestaurantRoles(RestaurantRole.CASHIER)
  current(@CurrentMembership() m: MembershipInfo, @Query('deviceId') deviceId?: string) {
    return this.shifts.current(m.restaurantId, m.userId, deviceId);
  }

  /** Who is open right now, on which till. Manager and up. */
  @Get('open')
  @RestaurantRoles(RestaurantRole.MANAGER)
  openShifts(@CurrentMembership() m: MembershipInfo) {
    return this.shifts.openShifts(m.restaurantId);
  }

  /** The three reports of a shift (income, items, drawer). Cashier and up, own shift only. */
  @Get(':shiftId/reports')
  @RestaurantRoles(RestaurantRole.CASHIER)
  async reports(
    @CurrentMembership() m: MembershipInfo,
    @Param('shiftId', ParseUUIDPipe) shiftId: string,
  ) {
    // detail() enforces "own shift unless manager"; the reports ride on it.
    const d = await this.shifts.detail(m.restaurantId, shiftId, m.userId, m.role);
    return d.reports;
  }

  /** Opens a shift with the cashier's code. Cashier and up. */
  @Post('open')
  @RestaurantRoles(RestaurantRole.CASHIER)
  open(@CurrentMembership() m: MembershipInfo, @Body() dto: OpenShiftDto) {
    return this.shifts.open(m.restaurantId, m.userId, dto);
  }

  /** The shift log, newest first. Manager and up. */
  @Get()
  @RestaurantRoles(RestaurantRole.MANAGER)
  list(@CurrentMembership() m: MembershipInfo, @Query('limit') limit?: string) {
    const n = Number(limit ?? 50);
    return this.shifts.list(m.restaurantId, Number.isFinite(n) ? Math.min(Math.max(n, 1), 200) : 50);
  }

  /** One shift with its money. Manager and up, or the cashier it belongs to. */
  @Get(':shiftId')
  @RestaurantRoles(RestaurantRole.CASHIER)
  detail(
    @CurrentMembership() m: MembershipInfo,
    @Param('shiftId', ParseUUIDPipe) shiftId: string,
  ) {
    return this.shifts.detail(m.restaurantId, shiftId, m.userId, m.role);
  }

  /** What closing this shift would carry over, table by table. Cashier and up, own shift only. */
  @Get(':shiftId/carry-preview')
  @RestaurantRoles(RestaurantRole.CASHIER)
  carryPreview(
    @CurrentMembership() m: MembershipInfo,
    @Param('shiftId', ParseUUIDPipe) shiftId: string,
  ) {
    return this.shifts.carryPreview(m.restaurantId, shiftId, m.userId, m.role);
  }

  /** Closes a shift. The cashier who opened it, or a manager and up. */
  @Post(':shiftId/close')
  @RestaurantRoles(RestaurantRole.CASHIER)
  close(
    @CurrentMembership() m: MembershipInfo,
    @Param('shiftId', ParseUUIDPipe) shiftId: string,
    @Body() dto: CloseShiftDto,
  ) {
    return this.shifts.close(m.restaurantId, shiftId, m.userId, m.role, dto);
  }
}
