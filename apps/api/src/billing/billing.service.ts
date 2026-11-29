import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { PaymobService } from './paymob.service';
import { CheckoutDto } from './dto/billing.dto';

@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly paymob: PaymobService,
  ) {}

  listPlans() {
    return this.prisma.plan.findMany({ where: { isActive: true }, orderBy: { monthlyPrice: 'asc' } });
  }

  /**
   * The price ALWAYS comes from our own plans table, never from the client.
   * Returns the Paymob checkout URL; nothing is activated until the webhook.
   */
  async createCheckout(restaurantId: string, user: { id: string; email: string; name: string }, dto: CheckoutDto) {
    const plan = await this.prisma.plan.findUnique({ where: { id: dto.planId } });
    if (!plan || !plan.isActive) throw errors.badRequest('PLAN_NOT_FOUND', 'Plan not found');
    if (!this.paymob.configured) {
      throw errors.badRequest('PAYMENTS_NOT_CONFIGURED', 'Payment provider is not configured');
    }

    const amount = dto.interval === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
    const amountCents = Math.round(Number(amount) * 100);

    const subscription = await this.prisma.subscription.findFirst({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
    });

    const invoice = await this.prisma.invoice.create({
      data: {
        restaurantId,
        subscriptionId: subscription?.id,
        number: `INV-${Date.now()}-${randomBytes(3).toString('hex')}`,
        amount,
        currency: plan.currency,
        status: 'PENDING',
      },
    });

    const intention = await this.paymob.createIntention({
      amountCents,
      currency: plan.currency,
      reference: invoice.id,
      itemName: `${plan.name} plan (${dto.interval.toLowerCase()})`,
      buyerEmail: user.email,
      buyerName: user.name,
    });

    const transaction = await this.prisma.paymentTransaction.create({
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

  invoices(restaurantId: string) {
    return this.prisma.invoice.findMany({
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
      await this.recordEvent('paymob', eventKey, obj, false);
      throw errors.paymentFailed('WEBHOOK_HMAC_INVALID', 'Webhook signature verification failed');
    }

    const seen = await this.prisma.paymentWebhookEvent.findUnique({
      where: { provider_eventKey: { provider: 'paymob', eventKey } },
    });
    if (seen?.processedAt) return { status: 'duplicate' };

    await this.recordEvent('paymob', eventKey, obj, true);

    const specialReference = String(obj.special_reference ?? '');
    if (!specialReference) {
      throw errors.paymentFailed('WEBHOOK_REFERENCE_MISSING', 'Missing special_reference');
    }
    const invoice = await this.prisma.invoice.findUnique({ where: { id: specialReference } });
    if (!invoice) throw errors.paymentFailed('WEBHOOK_INVOICE_UNKNOWN', 'Unknown invoice reference');

    const amountCents = Number(obj.amount_cents);
    if (amountCents !== Math.round(Number(invoice.amount) * 100) || obj.currency !== invoice.currency) {
      throw errors.paymentFailed('WEBHOOK_AMOUNT_MISMATCH', 'Amount or currency does not match the invoice');
    }

    const success = obj.success === true || obj.success === 'true';
    const paidAt = success ? new Date() : null;

    const subscription = invoice.subscriptionId
      ? await this.prisma.subscription.findUnique({
          where: { id: invoice.subscriptionId },
          include: { plan: true },
        })
      : await this.prisma.subscription.findFirst({
          where: { restaurantId: invoice.restaurantId },
          orderBy: { createdAt: 'desc' },
          include: { plan: true },
        });
    if (!subscription) throw errors.paymentFailed('WEBHOOK_SUBSCRIPTION_UNKNOWN', 'No subscription for invoice');

    const periodMs = subscription.interval === 'ANNUAL' ? 365 : 30;
    const periodStart = success ? new Date() : undefined;
    const periodEnd = success ? new Date(Date.now() + periodMs * 24 * 3600 * 1000) : undefined;

    await this.prisma.$transaction([
      this.prisma.paymentTransaction.updateMany({
        where: { invoiceId: invoice.id, provider: 'paymob' },
        data: { status: success ? 'PAID' : 'FAILED' },
      }),
      this.prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: success ? 'PAID' : 'FAILED', paidAt },
      }),
      this.prisma.subscription.update({
        where: { id: subscription.id },
        data: success
          ? { status: 'ACTIVE', currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }
          : { status: subscription.status === 'ACTIVE' ? 'PAST_DUE' : subscription.status },
      }),
      this.prisma.paymentWebhookEvent.update({
        where: { provider_eventKey: { provider: 'paymob', eventKey } },
        data: { processedAt: new Date() },
      }),
    ]);

    return { status: success ? 'paid' : 'failed' };
  }

  private async recordEvent(provider: string, eventKey: string, payload: unknown, hmacValid: boolean) {
    await this.prisma.paymentWebhookEvent.upsert({
      where: { provider_eventKey: { provider, eventKey } },
      create: { provider, eventKey, payload: payload as object, hmacValid },
      update: {},
    });
  }
}
