import {
  Body, Controller, DefaultValuePipe, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards,
} from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { AnalyticsService } from './analytics.service';
import { errors } from '../common/errors';
import { IngestEventDto } from './dto/events.dto';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, Public, RestaurantRoles } from '../common/decorators';
import { PublicEventRateLimitGuard } from '../common/rate-limit/public-event-rate-limit.guard';

@Controller()
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** Public event ingestion; same 404 semantics as the public menu itself. */
  @Public()
  @Post('public/menus/:slug/events')
  @UseGuards(PublicEventRateLimitGuard)
  @HttpCode(202)
  ingest(@Param('slug') slug: string, @Body() dto: IngestEventDto) {
    return this.analytics.ingest(slug, dto);
  }

  @Get('restaurants/:restaurantId/analytics/overview')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  overview(
    @CurrentMembership() m: MembershipInfo,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.analytics.overview(m.restaurantId, Math.min(days, 365));
  }

  /**
   * The currency analysis: one line per currency that has orders on record, and
   * no combined figure. The window is the restaurant's own calendar
   * (?period=today|week|month, or ?from=&to= as YYYY-MM-DD).
   */
  @Get('restaurants/:restaurantId/reports/currencies')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  currencies(
    @CurrentMembership() m: MembershipInfo,
    @Query('period') period?: 'today' | 'week' | 'month' | 'custom',
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    if (from !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
      throw errors.badRequest('DATE_INVALID', 'from must be YYYY-MM-DD');
    }
    if (to !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      throw errors.badRequest('DATE_INVALID', 'to must be YYYY-MM-DD');
    }
    if ((from === undefined) !== (to === undefined)) {
      throw errors.badRequest('DATE_INVALID', 'from and to go together');
    }
    return this.analytics.currenciesBreakdown(m.restaurantId, period ?? 'today', from, to);
  }

  /**
   * Collected money for one local day (?date=YYYY-MM-DD, default today in the
   * restaurant's timezone). Own query and never cached, so it cannot serve or
   * invalidate the 45s orders-stats cache.
   */
  @Get('restaurants/:restaurantId/reports/collected')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  collected(
    @CurrentMembership() m: MembershipInfo,
    @Query('date') date?: string,
  ) {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.badRequest('DATE_INVALID', 'date must be YYYY-MM-DD');
    }
    return this.analytics.collectedByMethod(m.restaurantId, date);
  }

  /**
   * End-of-day money for one local day, split by order type and payment
   * method. Cashier and up: it is the cashier's own end-of-day report.
   */
  @Get('restaurants/:restaurantId/reports/day')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.CASHIER)
  day(
    @CurrentMembership() m: MembershipInfo,
    @Query('date') date?: string,
  ) {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.badRequest('DATE_INVALID', 'date must be YYYY-MM-DD');
    }
    return this.analytics.dayReport(m.restaurantId, date, m.role);
  }

  /** What sold today per item. Cashier and up, same day window as the report above. */
  @Get('restaurants/:restaurantId/reports/items')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.CASHIER)
  items(
    @CurrentMembership() m: MembershipInfo,
    @Query('date') date?: string,
  ) {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.badRequest('DATE_INVALID', 'date must be YYYY-MM-DD');
    }
    return this.analytics.itemsReport(m.restaurantId, date);
  }

  /** The caller's own collected cash for one local day. Cashier and up; only orders they completed. */
  @Get('restaurants/:restaurantId/reports/my-collected')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.CASHIER)
  myCollected(
    @CurrentMembership() m: MembershipInfo,
    @Query('date') date?: string,
  ) {
    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw errors.badRequest('DATE_INVALID', 'date must be YYYY-MM-DD');
    }
    return this.analytics.collectedByMethod(m.restaurantId, date, m.userId);
  }

  @Get('restaurants/:restaurantId/analytics/orders')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  ordersStats(
    @CurrentMembership() m: MembershipInfo,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.analytics.ordersStats(m.restaurantId, Math.min(days, 365));
  }

  @Get('restaurants/:restaurantId/analytics/popular-products')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  popularProducts(
    @CurrentMembership() m: MembershipInfo,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.analytics.popularProducts(m.restaurantId, Math.min(days, 365));
  }

  @Get('restaurants/:restaurantId/analytics/popular-categories')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.MANAGER)
  popularCategories(
    @CurrentMembership() m: MembershipInfo,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    return this.analytics.popularCategories(m.restaurantId, Math.min(days, 365));
  }
}
