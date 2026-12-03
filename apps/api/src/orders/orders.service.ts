import { Inject, Injectable, Logger } from '@nestjs/common';
import { CollectedMethod, OrderStatus, Prisma } from '@prisma/client';
import { ORDER_NOTIFIER } from '../notifications/notifications.module';
import { OrderNotifier } from '../notifications/order-notifier';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { errors } from '../common/errors';
import { OrderEventsService } from './order-events.service';
import { SubscriptionsService } from '../billing/subscriptions.service';

/** Forward-only flow; cancel is allowed until the order is done. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  // Out for delivery is optional: a pickup order completes straight from READY.
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

/** What the kitchen screen works on, and the only statuses a kitchen account may set. */
export const KITCHEN_STATUSES: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY'];
export const KITCHEN_TARGETS: OrderStatus[] = ['PREPARING', 'READY'];

/**
 * The courier's own two moves. He never cancels and never touches an order
 * before the kitchen hands it over, so this is narrower than TRANSITIONS.
 */
const COURIER_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus[]>> = {
  READY: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['COMPLETED'],
};

/** The courier sees the customer's phone only while he is working the order. */
const COURIER_ACTIVE: OrderStatus[] = ['READY', 'OUT_FOR_DELIVERY'];

/** Statuses an order can leave the kitchen screen for. */
const KITCHEN_EXIT_STATUSES: string[] = ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

/**
 * What the kitchen stream may carry for a status event. In-scope statuses
 * pass through unchanged. When an order leaves the kitchen's scope the kitchen
 * only gets a redacted "gone" signal (no status value, no type), so its screen
 * can drop the ticket at once instead of waiting for the 20s poll. Anything
 * else (e.g. NEW) is not sent. Never carries customer data or money.
 */
export function kitchenStatusEvent<E extends { restaurantId: string; orderId: string; orderNumber: number; status: string; type: 'DELIVERY' | 'PICKUP' }>(
  event: E,
): E | { restaurantId: string; orderId: string; orderNumber: number; status: 'GONE' } | null {
  if (KITCHEN_STATUSES.includes(event.status as OrderStatus)) return event;
  if (KITCHEN_EXIT_STATUSES.includes(event.status)) {
    return { restaurantId: event.restaurantId, orderId: event.orderId, orderNumber: event.orderNumber, status: 'GONE' };
  }
  return null;
}

/** PII-free view for the kitchen: no customer name/phone/address and no money. */
function kitchenView(o: {
  id: string; orderNumber: number; status: OrderStatus; type: string; customerNotes: string | null; createdAt: Date;
  items: { id: string; productName: string; variantName: string | null; quantity: number; modifiers: unknown }[];
}) {
  return {
    id: o.id, orderNumber: o.orderNumber, status: o.status, type: o.type,
    notes: o.customerNotes, createdAt: o.createdAt,
    items: o.items.map((i) => ({ id: i.id, name: i.productName, variant: i.variantName, quantity: i.quantity,
      // option names only: prices are not the kitchen's business
      modifiers: Array.isArray(i.modifiers) ? (i.modifiers as { group?: string; option?: string }[]).map((m) => ({ group: m.group, option: m.option })) : [],
    })),
  };
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger('OrdersService');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ORDER_NOTIFIER) private readonly notifier: OrderNotifier,
    private readonly events: OrderEventsService,
    private readonly subscriptions: SubscriptionsService,
    private readonly adminDb: AdminPrismaService,
  ) {}

  list(restaurantId: string, status: OrderStatus | undefined, limit = 50) {
    return this.prisma.client.order.findMany({
      where: { restaurantId, ...(status ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: limit,
      include: { items: true },
    });
  }

  async listForKitchen(restaurantId: string, status: OrderStatus | undefined, limit = 50) {
    if (status && !KITCHEN_STATUSES.includes(status)) throw errors.forbiddenRole();
    const rows = await this.prisma.client.order.findMany({
      where: { restaurantId, status: status ?? { in: KITCHEN_STATUSES } },
      orderBy: { createdAt: 'asc' },
      take: limit,
      include: { items: true },
    });
    return rows.map(kitchenView);
  }

  async getForKitchen(restaurantId: string, orderId: string) {
    const order = await this.get(restaurantId, orderId);
    if (!KITCHEN_STATUSES.includes(order.status)) throw errors.forbiddenRole();
    return kitchenView(order);
  }

  async get(restaurantId: string, orderId: string) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, restaurantId },
      include: { items: true, statusLogs: { orderBy: { at: 'asc' } } },
    });
    if (!order) throw errors.orderNotFound();
    return order;
  }

  async updateStatus(
    restaurantId: string,
    orderId: string,
    next: OrderStatus,
    actorUserId: string | null = null,
    collectedMethod: CollectedMethod | null = null,
  ) {
    const order = await this.get(restaurantId, orderId);
    if (!TRANSITIONS[order.status].includes(next)) {
      throw errors.badRequest(
        'ORDER_STATUS_INVALID',
        `Cannot move an order from ${order.status} to ${next}`,
      );
    }
    // How the cash came in is a record, not a payment: an online-paid order has
    // nothing to collect, and paymentStatus / Paymob are never touched here.
    if (collectedMethod && order.paymentMethod !== 'CASH') throw errors.collectedMethodNotAllowed();
    const collected = collectedMethod && next === 'COMPLETED'
      ? { collectedMethod, collectedByUserId: actorUserId, collectedAt: new Date() }
      : {};
    // The status change and its log row land together: no status without a trail.
    const updated = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const row = await tx.order.update({
        where: { id: order.id },
        data: { status: next, ...collected },
        include: { items: true, restaurant: { select: { name: true } } },
      });
      await tx.orderStatusLog.create({ data: { orderId: order.id, status: next, actorUserId } });
      return row;
    });

    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: next, type: order.type,
    }));

    // Customer notification (WhatsApp/SMS) is best-effort: a provider
    // failure must never fail the status change itself.
    this.notifier
      .sendOrderStatus({
        customerPhone: order.customerPhone,
        orderNumber: order.orderNumber,
        status: next,
        restaurantName: updated.restaurant.name,
      })
      .catch((e) => this.logger.warn(`Customer notification failed: ${(e as Error).message}`));

    return updated;
  }

  /** Attach or update the courier on an order. Phone is stored digits-only. */
  /** Couriers of this restaurant, for the cashier's picker. */
  async listCouriers(restaurantId: string) {
    const rows = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: 'COURIER' },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ userId: r.userId, name: r.user.name, email: r.user.email, photoUrl: r.photoUrl ?? null }));
  }

  /** Assigns (or, with null, unassigns) a courier on an open DELIVERY order. */
  async assignCourier(restaurantId: string, orderId: string, courierUserId: string | null) {
    const order = await this.get(restaurantId, orderId);
    if (order.type !== 'DELIVERY' || order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotAssignable();
    if (!courierUserId) {
      return this.prisma.client.order.update({
        where: { id: order.id }, data: { courierUserId: null, courierAssignedAt: null }, include: { items: true },
      });
    }
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      include: { user: { select: { name: true } } },
    });
    if (!member || member.role !== 'COURIER') throw errors.courierInvalid();
    await this.assertCourierSeat(restaurantId, courierUserId);
    return this.prisma.client.order.update({
      where: { id: order.id },
      data: { courierUserId, courierAssignedAt: new Date(), courierName: member.user.name },
      include: { items: true },
    });
  }

  /**
   * The plan caps how many courier accounts may work at once. Invitations enforce
   * it going in; this enforces it on the way out, so a downgraded restaurant keeps
   * the oldest couriers in the slots and cannot put a courier past the cap to work.
   */
  private async assertCourierSeat(restaurantId: string, courierUserId: string) {
    const eff = await this.subscriptions.effectivePlan(restaurantId);
    const max = eff?.plan.maxCouriers ?? 0;
    const couriers = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: 'COURIER' },
      orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
      select: { userId: true },
    });
    const seat = couriers.findIndex((c) => c.userId === courierUserId);
    if (seat < 0 || seat >= max) throw errors.courierLimitReached();
  }

  /**
   * The courier's own board: only the orders assigned to him, and nothing else
   * of the restaurant. Items carry names and quantities, never prices.
   */
  async courierBoard(restaurantId: string, courierUserId: string) {
    const rows = await this.prisma.client.order.findMany({
      where: { restaurantId, courierUserId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { items: true },
    });
    // The four moments of each order he is carrying, so his screen can draw the
    // progress line instead of just a status word.
    const logs = rows.length
      ? await this.prisma.client.orderStatusLog.findMany({
        where: { orderId: { in: rows.map((r) => r.id) } },
        select: { orderId: true, status: true, at: true },
        orderBy: { at: 'asc' },
      })
      : [];
    const times = new Map<string, Partial<Record<string, string>>>();
    for (const l of logs) {
      const cur = times.get(l.orderId) ?? {};
      if (!cur[l.status]) cur[l.status] = l.at.toISOString();
      times.set(l.orderId, cur);
    }
    const rank = (s: OrderStatus) => (COURIER_ACTIVE.includes(s) ? 0 : 1);
    return rows
      .sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt.getTime() - a.createdAt.getTime())
      .map((o) => courierView(o, times.get(o.id) ?? {}));
  }

  /**
   * His own contact details, whether the customer may see his number, and the
   * two numbers he cares about today: how many he delivered, and how much cash
   * he is carrying from those deliveries.
   */
  async courierProfile(restaurantId: string, courierUserId: string) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      select: { phone: true, sharePhone: true, photoUrl: true, user: { select: { name: true } } },
    });
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId }, select: { timezone: true },
    });
    const tz = restaurant?.timezone ?? 'Africa/Cairo';
    const [window] = await this.adminDb.$queryRaw<{ start: Date; end: Date }[]>`
      SELECT (d::timestamp AT TIME ZONE ${tz}) AS "start",
             ((d + 1)::timestamp AT TIME ZONE ${tz}) AS "end"
      FROM (SELECT (now() AT TIME ZONE ${tz})::date AS d) s`;
    const [delivered, cash] = await Promise.all([
      this.prisma.client.orderStatusLog.count({
        where: {
          status: 'COMPLETED', at: { gte: window.start, lt: window.end },
          order: { restaurantId, courierUserId },
        },
      }),
      this.prisma.client.order.aggregate({
        where: {
          restaurantId, courierUserId, status: 'COMPLETED', collectedMethod: 'CASH',
          collectedAt: { gte: window.start, lt: window.end },
        },
        _sum: { total: true },
      }),
    ]);
    return {
      name: member?.user?.name ?? null,
      phone: member?.phone ?? null,
      photoUrl: member?.photoUrl ?? null,
      sharePhone: member?.sharePhone ?? false,
      today: { delivered, cashCollected: Number(cash._sum.total ?? 0) },
    };
  }

  async courierUpdateProfile(
    restaurantId: string,
    courierUserId: string,
    dto: { phone?: string; sharePhone?: boolean },
  ) {
    const phone = dto.phone === undefined ? undefined : (dto.phone.trim() || null);
    await this.prisma.client.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      data: {
        ...(phone !== undefined ? { phone } : {}),
        ...(dto.sharePhone !== undefined ? { sharePhone: dto.sharePhone } : {}),
      },
    });
    return this.courierProfile(restaurantId, courierUserId);
  }

  /**
   * His photo. Only he can set it, and the endpoint that calls this is the
   * courier's own door: an owner or a manager never writes someone else's face.
   */
  async courierSetPhoto(restaurantId: string, courierUserId: string, url: string) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      select: { role: true, photoUrl: true },
    });
    if (!member || member.role !== 'COURIER') throw errors.forbiddenRole();
    await this.prisma.client.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      data: { photoUrl: url },
    });
    return { photoUrl: url, previous: member.photoUrl };
  }

  async courierClearPhoto(restaurantId: string, courierUserId: string) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      select: { role: true, photoUrl: true },
    });
    if (!member || member.role !== 'COURIER') throw errors.forbiddenRole();
    await this.prisma.client.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      data: { photoUrl: null },
    });
    return { photoUrl: null, previous: member.photoUrl };
  }

  /** READY -> OUT_FOR_DELIVERY -> COMPLETED, on his own assigned order only. */
  async courierSetStatus(
    restaurantId: string,
    courierUserId: string,
    orderId: string,
    next: OrderStatus,
    collectedMethod: CollectedMethod | null = null,
  ) {
    // Filtered by courierUserId as well: someone else's order is simply not found.
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, restaurantId, courierUserId },
      select: { id: true, status: true, paymentMethod: true },
    });
    if (!order) throw errors.orderNotFound();
    if (!(COURIER_TRANSITIONS[order.status] ?? []).includes(next)) {
      throw errors.badRequest('ORDER_STATUS_INVALID', `A courier cannot move an order from ${order.status} to ${next}`);
    }
    // Delivering a cash order means saying how the money came in.
    if (next === 'COMPLETED' && order.paymentMethod === 'CASH' && !collectedMethod) {
      throw errors.collectedMethodRequired();
    }
    return this.updateStatus(restaurantId, orderId, next, courierUserId, collectedMethod);
  }

  async updateCourier(restaurantId: string, orderId: string, name: string | null, phone: string | null) {
    const order = await this.get(restaurantId, orderId);
    const digits = phone ? phone.replace(/[^0-9]/g, '') : null;
    if (digits && (digits.length < 8 || digits.length > 15)) {
      throw errors.badRequest('COURIER_PHONE_INVALID', 'Courier phone must be 8-15 digits');
    }
    return this.prisma.client.order.update({
      where: { id: order.id },
      data: {
        courierName: name?.trim() || null,
        courierPhone: digits,
      },
      include: { items: true },
    });
  }
}

/**
 * What a courier may see of an order. No prices on the items, the customer's
 * first name only, and the phone only while the order is his to work.
 */
function courierView(order: {
  id: string; orderNumber: number; status: OrderStatus; type: 'DELIVERY' | 'PICKUP';
  customerName: string; customerPhone: string; customerAddress: string | null; customerNotes: string | null;
  total: unknown; currency: string; paymentMethod: 'CASH' | 'ONLINE'; paymentStatus: string;
  createdAt: Date; courierAssignedAt: Date | null;
  items: { productName: string; variantName: string | null; quantity: number; modifiers: unknown }[];
}, times: Partial<Record<string, string>> = {}) {
  const active = COURIER_ACTIVE.includes(order.status);
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    createdAt: order.createdAt,
    courierAssignedAt: order.courierAssignedAt,
    customerFirstName: order.customerName.trim().split(/\s+/)[0],
    customerPhone: active ? order.customerPhone : null,
    customerAddress: order.customerAddress,
    customerNotes: order.customerNotes,
    items: order.items.map((i) => ({ productName: i.productName, variantName: i.variantName, quantity: i.quantity })),
    // Cash is collected at the door; an online order is already paid and shows no amount.
    amountToCollect: order.paymentMethod === 'CASH' ? order.total : null,
    paid: order.paymentMethod === 'ONLINE' && order.paymentStatus === 'PAID',
    currency: order.currency,
    timeline: {
      assignedAt: order.courierAssignedAt?.toISOString() ?? null,
      readyAt: times.READY ?? null,
      pickedUpAt: times.OUT_FOR_DELIVERY ?? null,
      deliveredAt: times.COMPLETED ?? null,
    },
  };
}
