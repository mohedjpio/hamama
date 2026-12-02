import {
  Body, Controller, Get, HttpCode, Post, Query, UseGuards,
} from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { BillingService } from './billing.service';
import { SubscriptionsService } from './subscriptions.service';
import { PaymobService } from './paymob.service';
import { CheckoutDto, CouponPreviewDto } from './dto/billing.dto';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, CurrentUser, AuthUser, MembershipInfo, Public, RestaurantRoles } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { WebhookRateLimitGuard } from '../common/rate-limit/webhook-rate-limit.guard';

@Controller()
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly subscriptions: SubscriptionsService,
    private readonly paymob: PaymobService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get('plans')
  plans() {
    return this.billing.listPlans();
  }

  @Get('restaurants/:restaurantId/subscription')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER) // billing/subscription is owner-only
  current(@CurrentMembership() m: MembershipInfo) {
    return this.subscriptions.current(m.restaurantId);
  }

  @Post('restaurants/:restaurantId/subscription/checkout')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER)
  async checkout(
    @CurrentMembership() m: MembershipInfo,
    @CurrentUser() user: AuthUser,
    @Body() dto: CheckoutDto,
  ) {
    const fullUser = await this.prisma.client.user.findUniqueOrThrow({ where: { id: user.id } });
    return this.billing.createCheckout(m.restaurantId, fullUser, dto);
  }

  @Post('restaurants/:restaurantId/subscription/coupon-preview')
  @HttpCode(200)
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER)
  couponPreview(@CurrentMembership() m: MembershipInfo, @Body() dto: CouponPreviewDto) {
    return this.billing.previewCoupon(m.restaurantId, dto);
  }

  @Post('restaurants/:restaurantId/subscription/cancel')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER)
  cancel(@CurrentMembership() m: MembershipInfo) {
    return this.subscriptions.cancel(m.restaurantId);
  }

  @Post('restaurants/:restaurantId/subscription/resume')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER)
  resume(@CurrentMembership() m: MembershipInfo) {
    return this.subscriptions.resume(m.restaurantId);
  }

  @Post('restaurants/:restaurantId/subscription/renew')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER)
  async renew(@CurrentMembership() m: MembershipInfo, @CurrentUser() user: AuthUser) {
    const sub = await this.subscriptions.current(m.restaurantId);
    if (!sub) return { error: 'no subscription' };
    const fullUser = await this.prisma.client.user.findUniqueOrThrow({ where: { id: user.id } });
    return this.billing.createCheckout(m.restaurantId, fullUser, {
      planId: sub.planId,
      interval: sub.interval,
    });
  }

  @Get('restaurants/:restaurantId/invoices')
  @UseGuards(RestaurantGuard)
  @RestaurantRoles(RestaurantRole.OWNER)
  invoiceHistory(@CurrentMembership() m: MembershipInfo) {
    return this.billing.invoices(m.restaurantId);
  }

  /**
   * Paymob transaction webhook. Public by design; trust comes from the HMAC,
   * the amount/currency/reference match, and idempotent processing. The
   * browser redirect is never used for activation.
   */
  @Public()
  @UseGuards(WebhookRateLimitGuard)
  @Post('billing/webhooks/paymob')
  @HttpCode(200)
  processWebhook(
    @Body() body: { obj?: Record<string, unknown> },
    @Query('hmac') hmac?: unknown,
  ) {
    const obj = body?.obj ?? {};
    const valid = this.paymob.verifyWebhookHmac(obj, hmac);
    // special_reference routes: order:<id> = customer order payment,
    // anything else = subscription invoice.
    const ref = String(obj.special_reference ?? '');
    if (ref.startsWith('order:')) return this.billing.processOrderPaymentWebhook(obj, valid);
    return this.billing.processPaymobWebhook(obj, valid);
  }
}
