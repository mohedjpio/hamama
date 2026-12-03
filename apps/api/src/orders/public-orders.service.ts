import { isUsable } from '../billing/subscriptions.service';
import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PaymobService } from '../billing/paymob.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { errors } from '../common/errors';
import { isOpenAt } from '../common/opening-hours';
import type { OpeningHours } from '../common/opening-hours';
import { CreateOrderDto } from './dto/orders.dto';
import { OrderEventsService } from './order-events.service';

/** Same rule as billing/public-menu: only these keep a restaurant online. */

/** Orders one phone can have open at a restaurant before it is capped. */
const ACTIVE_ORDER_STATUSES: OrderStatus[] = ['NEW', 'CONFIRMED', 'PREPARING'];
const MAX_ACTIVE_PER_PHONE = 3;

/**
 * Normalize a phone to digits only, so '+2010 111 2222' and '20101112222'
 * match at lookup time no matter how the customer typed it.
 */
export function normalizePhone(raw: string): string {
  return raw.trim().replace(/[^0-9]/g, '');
}

/**
 * Customer-facing order placement and status lookup. Everything priced here
 * comes from the database — the client sends only ids and quantities, so a
 * tampered price never reaches an order.
 */
@Injectable()
export class PublicOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly rateLimit: RateLimitService,
    private readonly orderEvents: OrderEventsService,
    private readonly paymob: PaymobService,
  ) {}

  private async onlineRestaurant(slug: string) {
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { slug },
      select: { id: true, currency: true, timezone: true, settings: { select: { openingHours: true } } },
    });
    if (!restaurant) throw errors.publicMenuNotFound();
    const subscription = await this.adminDb.subscription.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
      select: { status: true, currentPeriodEnd: true },
    });
    if (subscription && !isUsable(subscription)) throw errors.publicMenuNotFound();
    return restaurant;
  }

  async create(slug: string, dto: CreateOrderDto, ip: string) {
    const restaurant = await this.onlineRestaurant(slug);
    // Tracking and payment retry stay available around the clock; only new
    // orders respect the owner's opening hours.
    const hours = (restaurant.settings?.openingHours as OpeningHours | null) ?? null;
    if (!isOpenAt(hours, new Date(), restaurant.timezone)) throw errors.restaurantClosed();
    return this.prisma.withTenant(restaurant.id, async () => {

    // Abuse limits: a global per-IP flood cap, a per-restaurant burst limit,
    // AND a per-phone cap on open orders, so one script or one prankster
    // cannot bury an owner in fake orders.
    const flood = await this.rateLimit.allow(`order:${ip}`, 20, 10 * 60 * 1000);
    if (!flood) throw errors.tooMany();
    const allowed = await this.rateLimit.allow(`order:${ip}:${restaurant.id}`, 5, 10 * 60 * 1000);
    if (!allowed) throw errors.tooMany();

    const phone = normalizePhone(dto.customerPhone);
    const digitCount = phone.replace(/\D/g, '').length;
    if (digitCount < 8 || digitCount > 15) {
      throw errors.badRequest('ORDER_PHONE_INVALID', 'Phone number must be 8-15 digits');
    }
    if (dto.type === 'DELIVERY' && !dto.customerAddress?.trim()) {
      throw errors.badRequest('ORDER_ADDRESS_REQUIRED', 'Delivery orders need an address');
    }

    const activeForPhone = await this.prisma.client.order.count({
      where: { restaurantId: restaurant.id, customerPhone: phone, status: { in: ACTIVE_ORDER_STATUSES } },
    });
    if (activeForPhone >= MAX_ACTIVE_PER_PHONE) throw errors.tooMany();

    // Load every referenced product that is actually on the published menu,
    // with its variants and attached modifier groups, in one query.
    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.client.product.findMany({
      where: {
        id: { in: productIds },
        restaurantId: restaurant.id,
        isAvailable: true,
        category: { isActive: true, menu: { status: 'PUBLISHED' } },
      },
      include: {
        variants: { where: { isAvailable: true } },
        modifierGroups: { include: { group: { include: { options: { where: { isAvailable: true } } } } } },
      },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    const itemCreates: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    let total = new Prisma.Decimal(0);

    for (const item of dto.items) {
      const product = byId.get(item.productId);
      if (!product) {
        throw errors.badRequest('ORDER_ITEM_UNAVAILABLE', 'An item is not available on this menu');
      }

      let unit = product.basePrice;
      let variantName: string | null = null;
      if (product.variants.length > 0) {
        // A product with variants must be ordered through one of them.
        const variant = product.variants.find((v) => v.id === item.variantId);
        if (!variant) {
          throw errors.badRequest('ORDER_VARIANT_REQUIRED', 'Choose a size/variant for each item that has them');
        }
        unit = variant.price;
        variantName = variant.name;
      } else if (item.variantId) {
        throw errors.badRequest('ORDER_VARIANT_INVALID', 'This item has no variants');
      }

      const modifiers: { group: string; option: string; priceAdjustment: string }[] = [];
      const requested = item.modifierOptionIds ?? [];
      const optionIds = new Set(requested);
      for (const link of product.modifierGroups) {
        const group = link.group;
        const chosen = group.options.filter((o) => optionIds.has(o.id));
        if (chosen.length < group.minSelections || chosen.length > group.maxSelections) {
          throw errors.badRequest(
            'ORDER_MODIFIER_SELECTION_INVALID',
            `Modifier group "${group.name}" needs between ${group.minSelections} and ${group.maxSelections} choices`,
          );
        }
        for (const o of chosen) {
          unit = unit.add(o.priceAdjustment);
          modifiers.push({ group: group.name, option: o.name, priceAdjustment: o.priceAdjustment.toString() });
        }
      }
      // Reject option ids that belong to no group attached to this product.
      const knownOptionIds = new Set(product.modifierGroups.flatMap((l) => l.group.options.map((o) => o.id)));
      if (requested.some((id) => !knownOptionIds.has(id))) {
        throw errors.badRequest('ORDER_MODIFIER_INVALID', 'An option does not belong to this item');
      }

      const lineTotal = unit.mul(item.quantity);
      total = total.add(lineTotal);
      itemCreates.push({
        productId: product.id,
        productName: product.name,
        variantName,
        unitPrice: unit,
        quantity: item.quantity,
        modifiers,
        lineTotal,
      });
    }

    // Delivery zones: when the restaurant defines active zones, a DELIVERY
    // order must name one. The fee is added to the total and the zone's
    // minimum order applies to the items subtotal. The zone name and fee are
    // snapshotted on the order so later zone edits never rewrite history.
    let deliveryFee = new Prisma.Decimal(0);
    let deliveryZoneName: string | null = null;
    if (dto.type === 'DELIVERY') {
      const zones = await this.prisma.client.deliveryZone.findMany({
        where: { restaurantId: restaurant.id, isActive: true },
      });
      if (zones.length > 0) {
        if (!dto.deliveryZoneId) throw errors.deliveryZoneRequired();
        const zone = zones.find((z) => z.id === dto.deliveryZoneId);
        if (!zone) throw errors.deliveryZoneInvalid();
        if (total.lessThan(zone.minOrder)) throw errors.minOrderNotMet(zone.minOrder.toString());
        deliveryFee = zone.fee;
        deliveryZoneName = zone.name;
      }
    }
    const subtotal = total;
    total = total.add(deliveryFee);

    // Per-restaurant sequential order number, allocated under a row lock so
    // concurrent orders never collide.
    const order = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurant.id}::uuid FOR UPDATE`;
      const last = await tx.order.findFirst({
        where: { restaurantId: restaurant.id },
        orderBy: { orderNumber: 'desc' },
        select: { orderNumber: true },
      });
      return tx.order.create({
        data: {
          restaurantId: restaurant.id,
          orderNumber: (last?.orderNumber ?? 0) + 1,
          type: dto.type,
          customerName: dto.customerName.trim(),
          customerPhone: phone,
          customerAddress: dto.customerAddress?.trim() ?? null,
          customerNotes: dto.customerNotes?.trim() || null,
          subtotal,
          deliveryFee,
          deliveryZone: deliveryZoneName,
          total,
          currency: restaurant.currency,
          items: { create: itemCreates },
          statusLogs: { create: { status: 'NEW' } },
          // The customer's browser keeps this with their last order; it is the
          // only credential for the order's chat.
          chatToken: randomBytes(24).toString('base64url'),
        },
        select: {
          id: true, orderNumber: true, subtotal: true, deliveryFee: true, deliveryZone: true, total: true,
          currency: true, paymentMethod: true, paymentStatus: true, createdAt: true, chatToken: true,
        },
      });
    });

    // Online payment (Paymob): create the intention and park the order as
    // PENDING; only the HMAC-verified webhook marks it PAID.
    let paymentUrl: string | null = null;
    if ((dto.paymentMethod ?? 'CASH') === 'ONLINE') {
      if (!this.paymob.configured) {
        throw errors.badRequest('ONLINE_PAYMENT_UNAVAILABLE', 'Online payment is not configured for this restaurant');
      }
      const intention = await this.paymob.createIntention({
        amountCents: Math.round(Number(order.total) * 100),
        currency: order.currency,
        reference: `order:${order.id}`,
        itemName: `Order #${order.orderNumber}`,
        buyerEmail: `customer-${phone}@orders.invalid`,
        buyerName: dto.customerName.trim(),
        // Paymob sends the browser here after checkout; the page polls the
        // server for the real payment state, never trusting the redirect.
        returnUrl: `${process.env.WEB_BASE_URL ?? ''}/m/${slug}/order`,
      });
      await this.prisma.client.order.update({
        where: { id: order.id },
        data: { paymentMethod: 'ONLINE', paymentStatus: 'PENDING', paymentIntentionId: intention.id },
      });
      paymentUrl = intention.checkoutUrl;
    }

    // Analytics hook: an order event, aggregated like views/scans.
    await this.prisma.client.menuEvent.create({
      data: { restaurantId: restaurant.id, type: 'order' },
    });

    // Live push to any dashboard listening on the orders stream.
    this.orderEvents.publishNewOrder({
      restaurantId: restaurant.id,
      orderNumber: order.orderNumber,
      total: String(order.total),
      currency: order.currency,
      customerName: dto.customerName.trim(),
      type: dto.type,
      createdAt: order.createdAt.toISOString(),
    });

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      deliveryZone: order.deliveryZone,
      total: order.total,
      currency: order.currency,
      paymentMethod: (dto.paymentMethod ?? 'CASH') === 'ONLINE' ? 'ONLINE' : 'CASH',
      paymentStatus: paymentUrl ? 'PENDING' : 'UNPAID',
      paymentUrl,
      createdAt: order.createdAt,
    };
  
    });
  }

  /** Customer status lookup: order number + the phone it was placed with. */
  async lookup(slug: string, orderNumber: number, phoneRaw: string, ip: string) {
    const allowed = await this.rateLimit.allow(`order-lookup:${ip}`, 30, 60 * 1000);
    if (!allowed) throw errors.tooMany();

    const restaurant = await this.onlineRestaurant(slug);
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
        select: { photoUrl: true, user: { select: { name: true } } },
      })
      : null;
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

    const restaurant = await this.onlineRestaurant(slug);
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
        data: { paymentStatus: 'PENDING', paymentIntentionId: intention.id, paidAt: null },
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

    const restaurant = await this.onlineRestaurant(slug);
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
        await tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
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
