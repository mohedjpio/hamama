import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { errors } from '../common/errors';
import { PaymobService } from '../billing/paymob.service';
import { OrderEventsService } from './order-events.service';
import { PublicOrdersService, normalizePhone } from './public-orders.service';

/**
 * What a customer can do with an order they already placed: look it up with its
 * number and the phone it was placed with, retry a failed online payment, or
 * cancel it while the restaurant has not started. None of these create or price
 * anything, and all three answer the same way whether the order is missing or
 * the phone is wrong, so nobody can probe for orders.
 */
@Injectable()
export class PublicOrderTrackingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rateLimit: RateLimitService,
    private readonly paymob: PaymobService,
    private readonly orderEvents: OrderEventsService,
    private readonly publicOrders: PublicOrdersService,
  ) {}

  /** Customer status lookup: order number + the phone it was placed with. */
  async lookup(slug: string, orderNumber: number, phoneRaw: string, ip: string) {
    const allowed = await this.rateLimit.allow(`order-lookup:${ip}`, 30, 60 * 1000);
    if (!allowed) throw errors.tooMany();

    const restaurant = await this.publicOrders.onlineRestaurant(slug);
    return this.prisma.withTenant(restaurant.id, async () => {
    const phone = normalizePhone(phoneRaw);
    const order = await this.prisma.client.order.findFirst({
      where: { restaurantId: restaurant.id, orderNumber, customerPhone: phone },
      select: {
        orderNumber: true, status: true, type: true, total: true, currency: true, paymentMethod: true, paymentStatus: true, createdAt: true,
        subtotal: true, deliveryFee: true, deliveryZone: true, courierName: true, courierPhone: true,
        chatToken: true, courierUserId: true,
        items: {
          select: { productName: true, variantName: true, quantity: true, lineTotal: true, modifiers: true },
        },
      },
    });
    // Same response whether the number is wrong or the phone is: no oracle.
    if (!order) throw errors.orderNotFound();
    // The chat token only travels while the thread is open: a courier is
    // assigned and the order is not finished.
    const chatOpen = !!order.courierUserId && order.status !== 'COMPLETED' && order.status !== 'CANCELLED';
    const withChat = { ...order, chatToken: chatOpen ? order.chatToken : null, courierUserId: undefined };
    // Courier contact is exposed only while the order is out for delivery;
    // before and after that the customer has no reason to see it.
    if (order.status !== 'OUT_FOR_DELIVERY') {
      return { ...withChat, courierName: null, courierPhone: null, courierPhotoUrl: null };
    }
    // His face travels with his name while he is on the way.
    const courier = order.courierUserId
      ? await this.prisma.client.restaurantMember.findUnique({
        where: { restaurantId_userId: { restaurantId: restaurant.id, userId: order.courierUserId } },
        select: { photoUrl: true, sharePhone: true, user: { select: { name: true } } },
      })
      : null;
    // An assigned courier's phone reaches the customer only if he turned sharing on.
    if (order.courierUserId && !courier?.sharePhone) withChat.courierPhone = null;
    // The name he already shows the customer in the chat, when no name was typed by hand.
    return { ...withChat, courierName: order.courierName ?? courier?.user?.name ?? null, courierPhotoUrl: courier?.photoUrl ?? null };
  
    });
  }

  /**
   * Retry online payment for an order whose payment FAILED (or whose PENDING
   * intention was abandoned). Issues a fresh Paymob intention and returns a
   * new checkout URL. Phone check matches lookup(): no existence oracle.
   */
  async retryPayment(slug: string, orderNumber: number, phoneRaw: string, ip: string) {
    const allowed = await this.rateLimit.allow(`order-retry-pay:${ip}`, 10, 60 * 1000);
    if (!allowed) throw errors.tooMany();

    const restaurant = await this.publicOrders.onlineRestaurant(slug);
    const phone = normalizePhone(phoneRaw);
    const order = await this.prisma.withTenant(restaurant.id, () =>
      this.prisma.client.order.findFirst({
        where: { restaurantId: restaurant.id, orderNumber, customerPhone: phone },
        select: {
          id: true, orderNumber: true, total: true, currency: true,
          paymentMethod: true, paymentStatus: true, customerName: true, customerPhone: true,
        },
      }),
    );
    if (!order) throw errors.orderNotFound();
    if (order.paymentMethod !== 'ONLINE') {
      throw errors.badRequest('PAYMENT_NOT_ONLINE', 'This order was not placed with online payment');
    }
    if (order.paymentStatus === 'PAID') {
      throw errors.badRequest('PAYMENT_ALREADY_PAID', 'This order is already paid');
    }
    if (!this.paymob.configured) {
      throw errors.badRequest('ONLINE_PAYMENT_UNAVAILABLE', 'Online payment is not configured for this restaurant');
    }

    const intention = await this.paymob.createIntention({
      amountCents: Math.round(Number(order.total) * 100),
      currency: order.currency,
      reference: `order:${order.id}`,
      itemName: `Order #${order.orderNumber}`,
      buyerEmail: `customer-${order.customerPhone}@orders.invalid`,
      buyerName: order.customerName,
      returnUrl: `${process.env.WEB_BASE_URL ?? ''}/m/${slug}/order`,
    });
    await this.prisma.withTenant(restaurant.id, () =>
      this.prisma.client.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'PENDING', paymentIntentionId: intention.id, paidAt: null, version: { increment: 1 } },
      }),
    );
    return { paymentUrl: intention.checkoutUrl, paymentStatus: 'PENDING' };
  }

  /**
   * Customer self-cancel. Only while the restaurant has not accepted the
   * order yet (status NEW) and before any money moved: UNPAID cash orders,
   * or online orders whose payment was never started. A PENDING intention
   * is refused — the checkout may still complete — and anything PAID needs
   * the restaurant (refund implications). Phone check matches lookup(): no
   * existence oracle.
   */
  async cancel(slug: string, orderNumber: number, phoneRaw: string, ip: string) {
    const allowed = await this.rateLimit.allow(`order-cancel:${ip}`, 10, 60 * 1000);
    if (!allowed) throw errors.tooMany();

    const restaurant = await this.publicOrders.onlineRestaurant(slug);
    const phone = normalizePhone(phoneRaw);
    const order = await this.prisma.withTenant(restaurant.id, () =>
      this.prisma.client.order.findFirst({
        where: { restaurantId: restaurant.id, orderNumber, customerPhone: phone },
        select: { id: true, orderNumber: true, status: true, type: true, paymentStatus: true },
      }),
    );
    if (!order) throw errors.orderNotFound();
    if (order.status !== 'NEW') {
      throw errors.badRequest('ORDER_NOT_CANCELLABLE', 'The restaurant already started working on this order');
    }
    if (order.paymentStatus === 'PAID') {
      throw errors.badRequest('ORDER_ALREADY_PAID', 'This order is already paid; contact the restaurant');
    }
    if (order.paymentStatus === 'PENDING') {
      throw errors.badRequest('ORDER_PAYMENT_PENDING', 'A payment attempt is in progress for this order');
    }
    await this.prisma.withTenant(restaurant.id, () =>
      this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
        await tx.orderStatusLog.create({ data: { orderId: order.id, status: 'CANCELLED' } });
      }),
    );
    this.prisma.afterCommit(() =>
      this.orderEvents.publishStatus({
        restaurantId: restaurant.id, orderId: order.id, orderNumber: order.orderNumber, status: 'CANCELLED', type: order.type,
      }),
    );
    return { orderNumber: order.orderNumber, status: 'CANCELLED' };
  }
}
