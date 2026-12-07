import { Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { writeSystemEvent } from '../admin/restaurant-log';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { PaymobService } from './paymob.service';
import { CheckoutDto } from './dto/billing.dto';

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly paymob: PaymobService,
  ) {}

  listPlans() {
    return this.prisma.client.plan.findMany({ where: { isActive: true }, orderBy: { monthlyPrice: 'asc' } });
  }

  /**
   * The price ALWAYS comes from our own plans table, never from the client.
   * Returns the Paymob checkout URL; nothing is activated until the webhook.
   */
  async createCheckout(restaurantId: string, user: { id: string; email: string; name: string }, dto: CheckoutDto) {
    const plan = await this.prisma.client.plan.findUnique({ where: { id: dto.planId } });
    if (!plan || !plan.isActive) throw errors.badRequest('PLAN_NOT_FOUND', 'Plan not found');
    if (!this.paymob.configured) {
      throw errors.badRequest('PAYMENTS_NOT_CONFIGURED', 'Payment provider is not configured');
    }

    let amount = dto.interval === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;

    // Optional coupon: validated first, redeemed only after the payment
    // provider accepted the intention (so a provider outage never burns a code).
    // The webhook's amount check compares against the discounted invoice
    // amount, so the discount is what Paymob must actually charge.
    let couponToRedeem: string | null = null;
    if (dto.couponCode) {
      const ev = await this.evaluateCoupon(restaurantId, dto.couponCode, amount);
      amount = new Prisma.Decimal(ev.total);
      couponToRedeem = ev.couponId;
    }
    const amountCents = Math.round(Number(amount) * 100);

    const subscription = await this.prisma.client.subscription.findFirst({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
    });

    const invoice = await this.prisma.client.invoice.create({
      data: {
        restaurantId,
        subscriptionId: subscription?.id,
        number: `INV-${Date.now()}-${randomBytes(3).toString('hex')}`,
        amount,
        currency: plan.currency,
        planId: plan.id,
        interval: dto.interval,
        status: 'PENDING',
        couponId: couponToRedeem,
      },
    });

    const intention = await this.paymob.createIntention({
      amountCents,
      currency: plan.currency,
      reference: invoice.id,
      itemName: `${plan.name} plan (${dto.interval.toLowerCase()})`,
      buyerEmail: user.email,
      buyerName: user.name,
      returnUrl: `${(process.env.WEB_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '')}/dashboard/restaurants/${restaurantId}/billing`,
    });

    if (couponToRedeem) await this.redeemCoupon(restaurantId, couponToRedeem, invoice.id);

    const transaction = await this.prisma.client.paymentTransaction.create({
      data: {
        restaurantId,
        invoiceId: invoice.id,
        provider: 'paymob',
        providerRef: intention.id,
        amount,
        currency: plan.currency,
        status: 'PENDING',
      },
    });

    return {
      checkoutUrl: intention.checkoutUrl,
      invoice: { id: invoice.id, number: invoice.number, amount: invoice.amount, currency: invoice.currency },
      transactionId: transaction.id,
    };
  }

  /**
   * Read-only coupon check used by the preview endpoint and by checkout.
   * Nothing is recorded. Distinct error codes let the UI say exactly what is wrong.
   */
  async evaluateCoupon(restaurantId: string, rawCode: string, basePrice: Prisma.Decimal) {
    const code = rawCode.trim();
    // Platform-wide data: read through the admin client so redemptions by OTHER
    // restaurants count toward maxRedemptions (tenant-scoped reads hide them).
    const found = (await this.adminDb.coupon.findUnique({ where: { code } }))
      ?? (await this.adminDb.coupon.findUnique({ where: { code: code.toUpperCase() } }));
    if (!found) throw errors.badRequest('COUPON_NOT_FOUND', 'Coupon code not found');
    // Holds from abandoned payments expire first, so they never count below.
    await this.releaseStaleHolds(found.id);
    const coupon = { ...found, redemptions: await this.adminDb.couponRedemption.findMany({ where: { couponId: found.id } }) };
    if (!coupon.isActive) throw errors.badRequest('COUPON_INACTIVE', 'This coupon is no longer active');
    if (coupon.expiresAt && coupon.expiresAt < new Date()) throw errors.badRequest('COUPON_EXPIRED', 'This coupon has expired');
    if (coupon.redemptions.some((r) => r.restaurantId === restaurantId)) {
      throw errors.badRequest('COUPON_ALREADY_USED', 'You already used this coupon');
    }
    if (coupon.maxRedemptions != null && coupon.redemptions.length >= coupon.maxRedemptions) {
      throw errors.badRequest('COUPON_EXHAUSTED', 'This coupon has reached its usage limit');
    }
    const baseCents = Math.round(Number(basePrice) * 100);
    const offCents = coupon.percentOff != null
      ? Math.round(baseCents * coupon.percentOff / 100)
      : Math.min(baseCents, Math.round(Number(coupon.amountOff ?? 0) * 100));
    const totalCents = baseCents - offCents;
    // Paymob cannot charge zero; free activation is not built.
    if (totalCents <= 0) throw errors.badRequest('COUPON_TOTAL_ZERO', 'This coupon would make the total zero');
    return {
      couponId: coupon.id,
      code: coupon.code,
      percentOff: coupon.percentOff,
      amountOff: coupon.amountOff != null ? coupon.amountOff.toString() : null,
      original: (baseCents / 100).toFixed(2),
      discount: (offCents / 100).toFixed(2),
      total: (totalCents / 100).toFixed(2),
    };
  }

  async previewCoupon(restaurantId: string, dto: { planId: string; interval: 'MONTHLY' | 'ANNUAL'; couponCode: string }) {
    const plan = await this.prisma.client.plan.findUnique({ where: { id: dto.planId } });
    if (!plan || !plan.isActive) throw errors.badRequest('PLAN_NOT_FOUND', 'Plan not found');
    const base = dto.interval === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
    const { couponId: _omit, ...ev } = await this.evaluateCoupon(restaurantId, dto.couponCode, base);
    return { ...ev, currency: plan.currency };
  }

  /**
   * A redemption is a hold while its invoice is unpaid. Once the invoice is still PENDING after
   * COUPON_HOLD_MINUTES (default 120) the payment is treated as abandoned and the hold is released
   * (row deleted: the (coupon, restaurant) unique key would otherwise block a retry). PAID invoices
   * keep their redemption. Called lazily from evaluateCoupon, so no scheduler is needed.
   */
  async releaseStaleHolds(couponId: string): Promise<number> {
    const minutes = Number(process.env.COUPON_HOLD_MINUTES ?? 120);
    const cutoff = new Date(Date.now() - (Number.isFinite(minutes) && minutes > 0 ? minutes : 120) * 60 * 1000);
    const old = await this.adminDb.couponRedemption.findMany({
      where: { couponId, invoiceId: { not: null }, redeemedAt: { lt: cutoff } },
      select: { invoiceId: true },
    });
    if (old.length === 0) return 0;
    const pending = await this.adminDb.invoice.findMany({
      where: { id: { in: old.map((r) => r.invoiceId as string) }, status: 'PENDING' },
      select: { id: true },
    });
    if (pending.length === 0) return 0;
    const res = await this.adminDb.couponRedemption.deleteMany({
      where: { couponId, invoiceId: { in: pending.map((i) => i.id) } },
    });
    if (res.count > 0) this.logger.log(`coupon ${couponId}: released ${res.count} expired payment hold(s)`);
    return res.count;
  }

  /** Records the redemption; the unique constraint is the final guard against races. */
  private async redeemCoupon(restaurantId: string, couponId: string, invoiceId: string) {
    try {
      await this.adminDb.couponRedemption.create({ data: { couponId, restaurantId, invoiceId } });
    } catch {
      throw errors.badRequest('COUPON_ALREADY_USED', 'You already used this coupon');
    }
  }

  invoices(restaurantId: string) {
    return this.prisma.client.invoice.findMany({
      where: { restaurantId },
      include: { transactions: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Webhook processing. The webhook is the ONLY path that activates a
   * subscription. Idempotent on (provider, eventKey); all writes in one DB
   * transaction. Returns a small status object for the 200 response.
   */
  async processPaymobWebhook(obj: Record<string, unknown>, hmacValid: boolean) {
    const eventKey = `txn-${String(obj.id)}-${String(obj.success)}`;

    if (!hmacValid) {
      this.rejectWebhook(eventKey);
      throw errors.paymentFailed('WEBHOOK_HMAC_INVALID', 'Webhook signature verification failed');
    }

    const seen = await this.adminDb.paymentWebhookEvent.findUnique({
      where: { provider_eventKey: { provider: 'paymob', eventKey } },
    });
    if (seen?.processedAt) return { status: 'duplicate' };

    await this.recordEvent('paymob', eventKey, obj, true);

    const specialReference = String(obj.special_reference ?? '');
    if (!specialReference) {
      throw errors.paymentFailed('WEBHOOK_REFERENCE_MISSING', 'Missing special_reference');
    }
    const invoice = await this.adminDb.invoice.findUnique({ where: { id: specialReference } });
    if (!invoice) throw errors.paymentFailed('WEBHOOK_INVOICE_UNKNOWN', 'Unknown invoice reference');

    const amountCents = Number(obj.amount_cents);
    if (amountCents !== Math.round(Number(invoice.amount) * 100) || obj.currency !== invoice.currency) {
      throw errors.paymentFailed('WEBHOOK_AMOUNT_MISMATCH', 'Amount or currency does not match the invoice');
    }

    const success = obj.success === true || obj.success === 'true';
    const paidAt = success ? new Date() : null;

    const subscription = invoice.subscriptionId
      ? await this.adminDb.subscription.findUnique({
          where: { id: invoice.subscriptionId },
          include: { plan: true },
        })
      : await this.adminDb.subscription.findFirst({
          where: { restaurantId: invoice.restaurantId },
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        });
    if (!subscription) throw errors.paymentFailed('WEBHOOK_SUBSCRIPTION_UNKNOWN', 'No subscription for invoice');

    const interval = invoice.interval ?? subscription.interval;
    const periodMs = interval === 'ANNUAL' ? 365 : 30;
    const periodStart = success ? new Date() : undefined;
    const periodEnd = success ? new Date(Date.now() + periodMs * 24 * 3600 * 1000) : undefined;

    await this.adminDb.$transaction([
      this.adminDb.paymentTransaction.updateMany({
        where: { invoiceId: invoice.id, provider: 'paymob' },
        data: { status: success ? 'PAID' : 'FAILED' },
      }),
      this.adminDb.invoice.update({
        where: { id: invoice.id },
        data: { status: success ? 'PAID' : 'FAILED', paidAt },
      }),
      this.adminDb.subscription.update({
        where: { id: subscription.id },
        data: success
          ? { status: 'ACTIVE', currentPeriodStart: periodStart, currentPeriodEnd: periodEnd, cancelledAt: null, interval, ...(invoice.planId ? { planId: invoice.planId } : {}) }
          : { status: subscription.status === 'ACTIVE' ? 'PAST_DUE' : subscription.status },
      }),
      // A failed payment releases the coupon: the usage no longer counts toward the cap
      // and the restaurant can try the code again.
      ...(success ? [] : [this.adminDb.couponRedemption.deleteMany({ where: { invoiceId: invoice.id } })]),
      this.adminDb.paymentWebhookEvent.update({
        where: { provider_eventKey: { provider: 'paymob', eventKey } },
        data: { processedAt: new Date() },
      }),
      // A failed subscription payment is exactly the kind of thing the owner
      // would otherwise discover as a suspension, so it goes in the restaurant
      // timeline in the same transaction as the status change it caused.
      ...(success ? [] : [this.adminDb.adminAuditLog.create({
        data: {
          source: 'system',
          adminId: null,
          action: 'subscriptions.payment_failed',
          targetType: 'restaurant',
          targetId: invoice.restaurantId,
          metadata: { invoiceId: invoice.id, amount: String(invoice.amount), interval } as Prisma.InputJsonValue,
        },
      })]),
    ]);

    if (success && invoice.couponId) await this.recountCoupon(invoice.couponId, invoice.restaurantId, invoice.id);

    return { status: success ? 'paid' : 'failed' };
  }

  /**
   * A verified, amount-matched success always counts the coupon the customer paid with, even when
   * the hold was released earlier (failed webhook or expired hold). It may exceed the cap: the
   * customer already paid the discounted price. Best effort after the payment transaction: a
   * unique-key conflict (the restaurant already holds a newer redemption) is fine and is skipped.
   */
  private async recountCoupon(couponId: string, restaurantId: string, invoiceId: string) {
    try {
      const have = await this.adminDb.couponRedemption.findFirst({ where: { OR: [{ invoiceId }, { couponId, restaurantId }] } });
      if (have) return;
      await this.adminDb.couponRedemption.create({ data: { couponId, restaurantId, invoiceId } });
      this.logger.log(`coupon ${couponId}: re-counted redemption for paid invoice ${invoiceId}`);
    } catch (e) {
      this.logger.warn(`coupon ${couponId}: could not re-count redemption for invoice ${invoiceId}: ${(e as Error).name}`);
    }
  }

  /**
   * Customer order payment (special_reference = order:<id>). Same trust model
   * as subscription invoices: HMAC + amount/currency match + idempotency;
   * the browser redirect is never trusted. Writes go through the bypass
   * client: the webhook request has no tenant context.
   */
  async processOrderPaymentWebhook(obj: Record<string, unknown>, hmacValid: boolean) {
    // Normalized once, before the event key: the same transaction arriving as
    // `true` and as `"true"` is ONE event, not two.
    const success = obj.success === true || obj.success === 'true';
    const eventKey = `txn-${String(obj.id)}-${success}`;

    if (!hmacValid) {
      this.rejectWebhook(eventKey);
      throw errors.paymentFailed('WEBHOOK_HMAC_INVALID', 'Webhook signature verification failed');
    }

    const seen = await this.adminDb.paymentWebhookEvent.findUnique({
      where: { provider_eventKey: { provider: 'paymob', eventKey } },
    });
    if (seen?.processedAt) return { status: 'duplicate' };

    await this.recordEvent('paymob', eventKey, obj, true);

    const orderId = String(obj.special_reference ?? '').slice('order:'.length);
    const order = await this.adminDb.order.findUnique({ where: { id: orderId } });
    if (!order) throw errors.paymentFailed('WEBHOOK_ORDER_UNKNOWN', 'Unknown order reference');

    const amountCents = Number(obj.amount_cents);
    if (amountCents !== Math.round(Number(order.total) * 100) || obj.currency !== order.currency) {
      throw errors.paymentFailed('WEBHOOK_AMOUNT_MISMATCH', 'Amount or currency does not match the order');
    }

    try {
      const outcome = await this.adminDb.$transaction(async (tx: Prisma.TransactionClient) => {
        if (!success) {
          // A failure never un-pays an order: money that already landed stays landed,
          // whatever order the provider's retries arrive in.
          const downgraded = await tx.order.updateMany({
            where: { id: order.id, paymentStatus: { not: 'PAID' } },
            data: { paymentStatus: 'FAILED', paidAt: null, version: { increment: 1 } },
          });
          if (downgraded.count === 0) {
            await tx.paymentWebhookEvent.update({
              where: { provider_eventKey: { provider: 'paymob', eventKey } },
              data: { processedAt: new Date() },
            });
            return 'ignored';
          }
        } else {
          await tx.order.update({
            where: { id: order.id },
            data: { paymentStatus: 'PAID', paidAt: new Date(), version: { increment: 1 } },
          });
        }
        await tx.paymentTransaction.create({
          data: {
            restaurantId: order.restaurantId,
            provider: 'paymob',
            providerRef: String(obj.id ?? ''),
            amount: order.total,
            currency: order.currency,
            status: success ? 'PAID' : 'FAILED',
          },
        });
        if (!success) {
          // The customer sees "payment failed"; the restaurant's timeline gets
          // the same fact, in the transaction that recorded it.
          await writeSystemEvent(tx, 'orders.payment_failed', order.restaurantId, {
            orderId: order.id,
            amount: String(order.total),
            currency: order.currency,
          });
        }
        await tx.paymentWebhookEvent.update({
          where: { provider_eventKey: { provider: 'paymob', eventKey } },
          data: { processedAt: new Date() },
        });
        return success ? 'paid' : 'failed';
      });
      return { status: outcome };
    } catch (e) {
      // Two deliveries of the same event at the same moment: the loser hits the
      // (provider, providerRef) unique index. That is a duplicate, not an error to
      // hand back to Paymob, which would only retry it.
      if ((e as { code?: string }).code === 'P2002') return { status: 'duplicate' };
      throw e;
    }
  }

  /** Rejected (bad signature) events are never stored: only counted and logged. */
  rejectedWebhooks = 0;
  private rejectWebhook(eventKey: string): void {
    this.rejectedWebhooks += 1;
    this.logger.warn(`paymob webhook rejected: invalid HMAC (total since boot: ${this.rejectedWebhooks}, key ${eventKey.replace(/[^\w-]/g, '').slice(0, 40)})`);
  }

  private async recordEvent(provider: string, eventKey: string, payload: unknown, hmacValid: boolean) {
    try {
      await this.adminDb.paymentWebhookEvent.upsert({
        where: { provider_eventKey: { provider, eventKey } },
        create: { provider, eventKey, payload: payload as object, hmacValid },
        update: {},
      });
    } catch (e) {
      // Two deliveries of the same event at the same moment: the loser's create
      // collides on the (provider, eventKey) key. The event is already recorded,
      // which is the whole point of this row, so this is not an error.
      if ((e as { code?: string }).code !== 'P2002') throw e;
    }
  }
}
