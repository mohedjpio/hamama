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
import { CreateCounterOrderDto, CreateOrderDto, CreateTableOrderDto } from './dto/orders.dto';
import { OrderEventsService } from './order-events.service';
import { orderTotal } from './order-pricing';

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
      select: { id: true, currency: true, timezoneOffsetMinutes: true, settings: { select: { openingHours: true } } },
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

  /** Prices items from the database only: published menu, available products, variants, modifiers. */
  async priceItems(restaurantId: string, items: CreateOrderDto['items']) {
    const itemCreates: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    let total = new Prisma.Decimal(0);
    // Load every referenced product that is actually on the published menu,
    // with its variants and attached modifier groups, in one query.
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await this.prisma.client.product.findMany({
      where: {
        id: { in: productIds },
        restaurantId: restaurantId,
        isAvailable: true,
        category: { isActive: true, menu: { status: 'PUBLISHED' } },
      },
      include: {
        variants: { where: { isAvailable: true } },
        modifierGroups: { include: { group: { include: { options: { where: { isAvailable: true } } } } } },
      },
  });
    const byId = new Map(products.map((p) => [p.id, p]));


    for (const item of items) {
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


    return { itemCreates, total };
  }

  /** Delivery fee and zone snapshot, same rules for customer and counter orders. */
  async resolveDelivery(restaurantId: string, type: string, deliveryZoneId: string | undefined, total: Prisma.Decimal) {
    // Delivery zones: when the restaurant defines active zones, a DELIVERY
    // order must name one. The fee is added to the total and the zone's
    // minimum order applies to the items subtotal. The zone name and fee are
    // snapshotted on the order so later zone edits never rewrite history.
    let deliveryFee = new Prisma.Decimal(0);
    let deliveryZoneName: string | null = null;
    if (type === 'DELIVERY') {
      const zones = await this.prisma.client.deliveryZone.findMany({
        where: { restaurantId: restaurantId, isActive: true },
      });
      if (zones.length > 0) {
        if (!deliveryZoneId) throw errors.deliveryZoneRequired();
        const zone = zones.find((z) => z.id === deliveryZoneId);
        if (!zone) throw errors.deliveryZoneInvalid();
        if (total.lessThan(zone.minOrder)) throw errors.minOrderNotMet(zone.minOrder.toString());
        deliveryFee = zone.fee;
        deliveryZoneName = zone.name;
      }
  }

    return { deliveryFee, deliveryZoneName };
  }

  /**
   * A counter order keyed in by staff while the customer is present or on the phone.
   * Priced from the database exactly like an online order; always CASH / UNPAID (how it
   * was paid is recorded at completion). Starts CONFIRMED so the kitchen sees it at once.
   * No opening-hours check, no abuse limits (staff are authenticated), no customer
   * notification, and no analytics "order" event (it is not a menu conversion).
   */
  async createCounter(restaurantId: string, staffUserId: string, dto: CreateCounterOrderDto) {
    const phone = normalizePhone(dto.customerPhone);
    if (phone.length < 8 || phone.length > 15) {
      throw errors.badRequest('ORDER_PHONE_INVALID', 'Phone number must be 8-15 digits');
    }
    const type = dto.type ?? 'PICKUP';
    const restaurant = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { currency: true } });
    if (!restaurant) throw errors.orderNotFound();
    // The open shift on this till owns the order: its undelivered orders are
    // what stops the till closing.
    const shift = await this.prisma.client.shift.findFirst({
      where: staffUserId
        ? (dto.deviceId
          ? { restaurantId, deviceId: dto.deviceId, status: 'OPEN' }
          : { restaurantId, userId: staffUserId, status: 'OPEN' })
        // An order from outside (platform or customer) is not tied to a till: it
        // joins the one open shift when there is exactly one, and otherwise waits
        // unassigned for the next shift to open.
        : { restaurantId, status: 'OPEN' as const },
      select: { id: true },
    });
    let externalShiftId: string | null = shift?.id ?? null;
    if (!staffUserId) {
      const open = await this.prisma.client.shift.count({ where: { restaurantId, status: 'OPEN' } });
      externalShiftId = open === 1 ? shift?.id ?? null : null;
    }
    // A counter order is rung up on an open till, whoever is ringing it: owner,
    // manager and cashier alike. Where the restaurant uses shifts at all, a
    // closed till refuses the order instead of writing one that belongs to no
    // shift. A restaurant that never opens a shift keeps working.
    if (staffUserId && !shift) {
      const everOpened = await this.prisma.client.shift.count({ where: { restaurantId } });
      if (everOpened > 0) throw errors.shiftClosedForOrders();
    }

    const { itemCreates, total: itemsTotal } = await this.priceItems(restaurantId, dto.items);
    const { deliveryFee, deliveryZoneName } = await this.resolveDelivery(restaurantId, type, dto.deliveryZoneId, itemsTotal);
    const total = orderTotal({ subtotal: itemsTotal, deliveryFee });

    const order = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurantId}::uuid FOR UPDATE`;
      // Share-lock the shift this order would belong to. A close holds the same
      // row FOR UPDATE while it counts undelivered orders, so an order either
      // lands before that count or finds the till closed and belongs to no shift.
      let shiftId = staffUserId ? shift?.id ?? null : externalShiftId;
      if (shiftId) {
        const still = await tx.$queryRaw<{ status: string }[]>`
          SELECT status FROM "Shift" WHERE id = ${shiftId}::uuid FOR SHARE`;
        if (!still.length || still[0].status !== 'OPEN') shiftId = null;
      }
      return this.createWithOrderNumber(tx, restaurantId, (orderNumber) => tx.order.create({
        data: {
          restaurantId,
          orderNumber,
          status: 'CONFIRMED',
          type,
          customerName: dto.customerName.trim(),
          customerPhone: phone,
          customerAddress: dto.customerAddress?.trim() || null,
          customerNotes: dto.customerNotes?.trim() || null,
          subtotal: itemsTotal,
          deliveryFee,
          deliveryZone: deliveryZoneName,
          total,
          currency: restaurant.currency,
          createdByUserId: staffUserId,
          shiftId,
          items: { create: itemCreates },
          statusLogs: { create: [{ status: 'NEW', actorUserId: staffUserId }, { status: 'CONFIRMED', actorUserId: staffUserId }] },
        },
        include: { items: true },
      }));
    });
    this.prisma.afterCommit(() => this.orderEvents.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: 'CONFIRMED', type: order.type,
    }));
    return order;
  }

  /**
   * Allocates the next per-restaurant order number and builds the order in one
   * step. The restaurant row lock already serializes creates; the unique index on
   * (restaurantId, orderNumber) is the backstop. If something took the number
   * between the read and the insert, roll back to a savepoint and try once with
   * the next number instead of failing the order.
   */
  private async createWithOrderNumber<T>(
    tx: Prisma.TransactionClient,
    restaurantId: string,
    build: (orderNumber: number) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const last = await tx.order.findFirst({ where: { restaurantId }, orderBy: { orderNumber: 'desc' }, select: { orderNumber: true } });
      await tx.$executeRaw`SAVEPOINT order_number`;
      try {
        const created = await build((last?.orderNumber ?? 0) + 1);
        await tx.$executeRaw`RELEASE SAVEPOINT order_number`;
        return created;
      } catch (e) {
        if (attempt > 0 || !(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT order_number`;
      }
    }
  }

  /**
   * Resolve a table QR token to the shop and table it belongs to, plus whether a
   * till is open. The token is the only credential: it is permanent until the
   * owner rotates it, so this lookup is deliberately cheap and read-only.
   */
  async tableContext(token: string) {
    const table = await this.adminDb.diningTable.findUnique({
      where: { token },
      select: {
        id: true, name: true, restaurantId: true,
        restaurant: { select: { slug: true, name: true, currency: true, locale: true } },
      },
    });
    if (!table) throw errors.tableNotFound();
    const openShifts = await this.adminDb.shift.count({
      where: { restaurantId: table.restaurantId, status: 'OPEN' },
    });
    const openSession = await this.adminDb.tableSession.findFirst({
      where: { tableId: table.id, closedAt: null },
      select: { id: true },
      orderBy: { openedAt: 'desc' },
    });
    return {
      restaurant: {
        name: table.restaurant.name,
        slug: table.restaurant.slug,
        currency: table.restaurant.currency,
        locale: table.restaurant.locale,
      },
      table: { id: table.id, name: table.name },
      /** The party currently seated, or null when the table is free. */
      sessionId: openSession?.id ?? null,
      // False means the order will be held for the next shift: the guest is told
      // that plainly instead of seeing a confirmation for food nobody has seen.
      shiftOpen: openShifts > 0,
    };
  }

  /**
   * A guest orders from a table. The order is a normal order of type DINE_IN
   * with the table and its session attached; nothing is priced from the client.
   *
   * With no till open the order is still written, but with no shift and no
   * session, which is exactly the state the cashier board ignores. When a shift
   * opens it adopts these orders once (the same path an external order takes),
   * so nothing is counted twice.
   */
  async createTableOrder(token: string, dto: CreateTableOrderDto, ip: string) {
    const table = await this.adminDb.diningTable.findUnique({
      where: { token },
      select: { id: true, name: true, restaurantId: true, restaurant: { select: { currency: true } } },
    });
    if (!table) throw errors.tableNotFound();

    return this.prisma.withTenant(table.restaurantId, async () => {
      // Same abuse limits as the public menu: a photographed code must not be
      // able to flood the till.
      const flood = await this.rateLimit.allow(`table-order:${ip}`, 20, 10 * 60 * 1000);
      if (!flood) throw errors.tooMany();
      const burst = await this.rateLimit.allow(`table-order:${ip}:${table.restaurantId}`, 5, 10 * 60 * 1000);
      if (!burst) throw errors.tooMany();

      const guestName = dto.guestName.trim();
      if (guestName.length < 2) throw errors.badRequest('ORDER_NAME_REQUIRED', 'A guest name is needed');

      const { itemCreates, total: itemsTotal } = await this.priceItems(table.restaurantId, dto.items);

      // An order from a table is not tied to one till: it joins the single open
      // shift when there is exactly one, and otherwise waits unassigned.
      const shift = await this.prisma.client.shift.findFirst({
        where: { restaurantId: table.restaurantId, status: 'OPEN' },
        select: { id: true },
        orderBy: { openedAt: 'asc' },
      });
      // With more than one till open the guest is still sitting at a table, so the
      // order goes to the till that opened first instead of waiting for a shift
      // that may never come. (An external order has no table to point at, which is
      // why it waits in that case; a table order does.)
      const shiftId = shift?.id ?? null;

      const order = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${table.restaurantId}::uuid FOR UPDATE`;
        // Re-check the shift under a share lock: a close holds the row while it
        // counts, so this order either lands before that count or belongs to no
        // shift and waits for the next one.
        let liveShiftId = shiftId;
        if (liveShiftId) {
          const still = await tx.$queryRaw<{ status: string }[]>`
            SELECT status FROM "Shift" WHERE id = ${liveShiftId}::uuid FOR SHARE`;
          if (!still.length || still[0].status !== 'OPEN') liveShiftId = null;
        }
        // One OPEN session per table, not per shift: the party is still sitting,
        // so a round ordered after the till changed joins the same bill. The
        // session is stamped with the shift that was open when it opened, for the
        // record only; the money follows the drawer that collects it.
        let sessionId: string | null = null;
        if (liveShiftId) {
          const open = await tx.tableSession.findFirst({
            where: { tableId: table.id, closedAt: null },
            select: { id: true },
          });
          if (open) sessionId = open.id;
          else {
            try {
              sessionId = (await tx.tableSession.create({
                data: { restaurantId: table.restaurantId, tableId: table.id, shiftId: liveShiftId },
                select: { id: true },
              })).id;
            } catch (e) {
              // Two guests ordering at the same instant: the partial unique index
              // refuses the second create, so the loser joins the winner's session.
              if ((e as { code?: string }).code !== 'P2002') throw e;
              const won = await tx.tableSession.findFirstOrThrow({
                where: { tableId: table.id, closedAt: null },
                select: { id: true },
              });
              sessionId = won.id;
            }
          }
        }
        return this.createWithOrderNumber(tx, table.restaurantId, (orderNumber) => tx.order.create({
          data: {
            restaurantId: table.restaurantId,
            orderNumber,
            status: 'CONFIRMED',
            type: 'DINE_IN',
            customerName: guestName,
            // Dine-in guests pay at the till and leave no phone number.
            customerPhone: '',
            customerNotes: dto.notes?.trim() || null,
            subtotal: itemsTotal,
            deliveryFee: new Prisma.Decimal(0),
            total: itemsTotal,
            currency: table.restaurant.currency,
            createdByUserId: null,
            shiftId: liveShiftId,
            tableId: table.id,
            tableLabel: table.name,
            sessionId,
            items: { create: itemCreates },
            statusLogs: { create: { status: 'NEW' } },
          },
          select: {
            id: true, orderNumber: true, total: true, currency: true, createdAt: true,
            status: true, shiftId: true, sessionId: true,
          },
        }));
      });

      // The board reads by shift, so a shift-less order is invisible to the
      // cashier until a shift opens and adopts it.
      return {
        orderNumber: order.orderNumber,
        tableName: table.name,
        total: order.total,
        currency: order.currency,
        queued: !order.shiftId,
        status: order.status,
        // The party's session: the guest's screen keys its order strip to it, so a
        // strip from an earlier party never shows up for the next one.
        sessionId: order.sessionId,
      };
    });
  }

  async create(slug: string, dto: CreateOrderDto, ip: string) {
    const restaurant = await this.onlineRestaurant(slug);
    // Tracking and payment retry stay available around the clock; only new
    // orders respect the owner's opening hours.
    const hours = (restaurant.settings?.openingHours as OpeningHours | null) ?? null;
    if (!isOpenAt(hours, new Date(), restaurant.timezoneOffsetMinutes)) throw errors.restaurantClosed();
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

    const { itemCreates, total: itemsTotal } = await this.priceItems(restaurant.id, dto.items);
    const { deliveryFee, deliveryZoneName } = await this.resolveDelivery(restaurant.id, dto.type, dto.deliveryZoneId, itemsTotal);
    const subtotal = itemsTotal;
    const total = orderTotal({ subtotal, deliveryFee });

    // Per-restaurant sequential order number, allocated under a row lock so
    // concurrent orders never collide.
    const order = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurant.id}::uuid FOR UPDATE`;
      return this.createWithOrderNumber(tx, restaurant.id, (orderNumber) => tx.order.create({
        data: {
          restaurantId: restaurant.id,
          orderNumber,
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
      }));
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
        data: { paymentMethod: 'ONLINE', paymentStatus: 'PENDING', paymentIntentionId: intention.id, version: { increment: 1 } },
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
