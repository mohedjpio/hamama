import { Inject, Injectable, Logger } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { CollectedMethod, OrderStatus, Prisma } from '@prisma/client';
import { ORDER_NOTIFIER } from '../notifications/notifications.module';
import { OrderNotifier } from '../notifications/order-notifier';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { errors } from '../common/errors';
import { owesNothingWhere } from './table-settlement';
import { OrderEventsService } from './order-events.service';
import { PublicOrdersService, normalizePhone } from './public-orders.service';
import { PrintingService } from '../printing/printing.service';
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

/** The courier sees the customer's phone only while he is working the order. */
export const COURIER_ACTIVE: OrderStatus[] = ['READY', 'OUT_FOR_DELIVERY'];

/** Statuses an order can leave the kitchen screen for. */
const KITCHEN_EXIT_STATUSES: string[] = ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

/**
 * What the kitchen stream may carry for a status event. In-scope statuses
 * pass through unchanged. When an order leaves the kitchen's scope the kitchen
 * only gets a redacted "gone" signal (no status value, no type), so its screen
 * can drop the ticket at once instead of waiting for the 20s poll. Anything
 * else (e.g. NEW) is not sent. Never carries customer data or money.
 */
export function kitchenStatusEvent<E extends { restaurantId: string; orderId: string; orderNumber: number; status: string; type: 'DELIVERY' | 'PICKUP' | 'DINE_IN' }>(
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
  editLogs?: { at: Date }[];
}) {
  return {
    id: o.id, orderNumber: o.orderNumber, status: o.status, type: o.type,
    notes: o.customerNotes, createdAt: o.createdAt,
    // When staff last changed the order, so the kitchen can see the ticket is not the one it started on.
    editedAt: o.editLogs && o.editLogs.length ? o.editLogs[o.editLogs.length - 1].at : null,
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
    private readonly publicOrders: PublicOrdersService,
    private readonly printing: PrintingService,
  ) {}

  async list(
    restaurantId: string,
    status: OrderStatus | undefined,
    limit = 50,
    role?: string,
    userId?: string,
    filters: { scope?: 'live' | 'history'; type?: 'DELIVERY' | 'PICKUP'; method?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE' } = {},
  ) {
    const history = filters.scope === 'history';
    const where: Record<string, unknown> = {
      restaurantId,
      ...(status ? { status } : history ? { status: { in: ['COMPLETED', 'CANCELLED'] } } : {}),
      ...(filters.type ? { type: filters.type } : {}),
    };
    // ONLINE is a payment, not a collection method: it filters on how the order was paid.
    if (filters.method === 'ONLINE') where.paymentMethod = 'ONLINE';
    else if (filters.method) where.collectedMethod = filters.method;
    // A cashier works the queue of the shift he has open. With no open shift his
    // board is empty: orders that arrived while the till was shut wait for the
    // next shift instead of appearing in front of him.
    if (role === 'CASHIER') {
      const mine = await this.prisma.client.shift.findFirst({
        where: { restaurantId, userId, status: 'OPEN' }, select: { id: true },
      });
      if (!mine) return [];
      // Counter and delivery orders belong to the shift that rang them. A table
      // order does not: the guest is in the room, so it shows on every open till
      // of the restaurant whichever shift adopted it, and the cashier who takes
      // the cash has it moved to his own drawer (see collect()).
      where.OR = [
        { shiftId: mine.id },
        { type: 'DINE_IN', shift: { status: 'OPEN' } },
        // A table order whose shift has closed but whose money is still owed
        // stays on every open till: the party is in the room and the debt is real.
        { type: 'DINE_IN', status: { not: 'CANCELLED' }, NOT: owesNothingWhere },
      ];
    }
    const rows = await this.prisma.client.order.findMany({
      where,
      orderBy: history ? [{ createdAt: 'desc' }] : [{ status: 'asc' }, { createdAt: 'desc' }],
      take: limit,
      include: { items: true, editLogs: { orderBy: { at: 'asc' }, include: { actor: { select: { name: true } } } } },
    });
    return this.decorate(restaurantId, rows, role, userId);
  }

  /**
   * Staff view of orders. `delayed` / `readyAt`: an order that has sat READY or
   * OUT_FOR_DELIVERY longer than the restaurant's delay limit (same limit the courier
   * report uses). A cashier sees the customer's phone only while the order is active
   * (READY / OUT_FOR_DELIVERY), like the courier.
   */
  async decorate<T extends { id: string; status: OrderStatus; customerPhone: string; createdByUserId?: string | null }>(
    restaurantId: string, rows: T[], role?: string, userId?: string,
  ) {
    const active = rows.filter((o) => COURIER_ACTIVE.includes(o.status));
    const ready = new Map<string, Date>();
    let limit = 45;
    if (active.length) {
      const [restaurant, logs] = await Promise.all([
        this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { courierDelayMinutes: true } }),
        this.prisma.client.orderStatusLog.findMany({
          where: { orderId: { in: active.map((o) => o.id) }, status: 'READY' },
          select: { orderId: true, at: true }, orderBy: { at: 'asc' },
        }),
      ]);
      limit = restaurant?.courierDelayMinutes ?? 45;
      for (const l of logs) if (!ready.has(l.orderId)) ready.set(l.orderId, l.at);
    }
    const now = Date.now();
    return rows.map((o) => {
      const at = ready.get(o.id) ?? null;
      const delayed = at ? now - at.getTime() > limit * 60000 : false;
      // A cashier is not shown a phone number the order itself hides: the edit trail hides it too.
      const hidePhone = role === 'CASHIER' && !COURIER_ACTIVE.includes(o.status) && !(userId && o.createdByUserId === userId);
      const logs = (o as { editLogs?: { changes: unknown }[] }).editLogs;
      const editLogs = logs && hidePhone
        ? logs.map((l) => ({ ...l, changes: (Array.isArray(l.changes) ? l.changes as { field: string }[] : []).map((c) => (c.field === 'customerPhone' ? { ...c, from: '••••', to: '••••' } : c)) }))
        : logs;
      return {
        ...o,
        ...(editLogs ? { editLogs } : {}),
        readyAt: at,
        delayed,
        ...(role === 'CASHIER' && !COURIER_ACTIVE.includes(o.status) && !(userId && o.createdByUserId === userId) ? { customerPhone: null as string | null } : {}),
      };
    });
  }

  async getForStaff(restaurantId: string, orderId: string, role?: string, userId?: string) {
    const o = await this.get(restaurantId, orderId);
    const [d] = await this.decorate(restaurantId, [o], role, userId);
    return d;
  }

  async listForKitchen(restaurantId: string, status: OrderStatus | undefined, limit = 50) {
    if (status && !KITCHEN_STATUSES.includes(status)) throw errors.forbiddenRole();
    const rows = await this.prisma.client.order.findMany({
      where: { restaurantId, status: status ?? { in: KITCHEN_STATUSES } },
      orderBy: { createdAt: 'asc' },
      take: limit,
      include: { items: true, editLogs: { orderBy: { at: 'desc' }, take: 1, select: { at: true } } },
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
      include: { items: true, statusLogs: { orderBy: { at: 'asc' } }, editLogs: { orderBy: { at: 'asc' }, include: { actor: { select: { name: true } } } } },
    });
    if (!order) throw errors.orderNotFound();
    return order;
  }

  /**
   * The restaurant-wide order edit password. A cashier or a manager must type it
   * to edit or cancel an order; the owner is not asked.
   */
  async assertEditPassword(restaurantId: string, role: string | undefined, password?: string) {
    // The owner is the one who sets the password and is never asked. Everyone below, manager included, is.
    if (!role || role === 'OWNER') return;
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId }, select: { editPasswordHash: true },
    });
    if (!restaurant?.editPasswordHash) throw errors.editPasswordNotSet();
    if (!password) throw errors.editPasswordRequired();
    const ok = await bcrypt.compare(password, restaurant.editPasswordHash);
    if (!ok) throw errors.editPasswordInvalid();
  }

  /**
   * The discount password: the same restaurant password, but nobody is exempt,
   * the owner included. A discount is money off the bill, and the owner asked for
   * whoever gives one to type the password. Editing, cancelling and the courier
   * keep their own rule (the owner is not asked there).
   */
  async assertDiscountPassword(restaurantId: string, password?: string) {
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId }, select: { editPasswordHash: true },
    });
    if (!restaurant?.editPasswordHash) throw errors.editPasswordNotSet();
    if (!password) throw errors.editPasswordRequired();
    const ok = await bcrypt.compare(password, restaurant.editPasswordHash);
    if (!ok) throw errors.editPasswordInvalid();
  }

  /** Sets or clears the restaurant's order edit password. Manager and up. */
  async setEditPassword(restaurantId: string, password: string | null) {
    await this.prisma.client.restaurant.update({
      where: { id: restaurantId },
      data: { editPasswordHash: password ? await bcrypt.hash(password, 10) : null },
    });
    return { isSet: !!password };
  }

  async editPasswordState(restaurantId: string) {
    const r = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId }, select: { editPasswordHash: true },
    });
    return { isSet: !!r?.editPasswordHash };
  }

  /**
   * Taking the money for a counter order. At the counter the food is handed over
   * and the money taken at the same moment, so a pickup order is delivered by
   * this call and never sits undelivered waiting for a second tap. A delivery
   * order only records the money: the courier still marks it delivered.
   */
  async collect(
    restaurantId: string,
    orderId: string,
    actorUserId: string,
    collectedMethod: CollectedMethod,
    deviceId?: string,
  ) {
    const order = await this.get(restaurantId, orderId);
    // A table order can be settled on any till that is open now, even when the
    // shift that rang it has since closed: the party is still in the room and the
    // money is still owed. The cash goes into the drawer that takes it. Counter
    // and delivery orders keep waiting for their own shift.
    if (order.type === 'DINE_IN') {
      const drawer = await this.openShiftFor(restaurantId, actorUserId, deviceId);
      if (!drawer) throw errors.orderShiftClosed();
    } else {
      await this.assertShiftOpenFor(order);
    }
    if (order.status === 'CANCELLED') throw errors.badRequest('ORDER_CANCELLED', 'A cancelled order has no money to collect');
    if (order.paymentMethod !== 'CASH') throw errors.collectedMethodNotAllowed();
    if (order.collectedAt) throw errors.orderAlreadyCollected();

    const next: OrderStatus = order.type === 'PICKUP' && order.status !== 'COMPLETED' ? 'COMPLETED' : order.status;
    const updated = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // One settle only: the write is conditional on collectedAt still being null,
      // so a second cashier tapping at the same moment loses here instead of
      // collecting twice and queueing a second receipt.
      const claimed = await tx.order.updateMany({
        where: { id: order.id, collectedAt: null, version: order.version },
        data: { status: next, collectedMethod, collectedByUserId: actorUserId, collectedAt: new Date(), version: { increment: 1 } },
      });
      if (claimed.count !== 1) {
        // Which condition lost decides what the cashier is told: money already
        // taken, or the order moved under this tap.
        const now = await tx.order.findUnique({ where: { id: order.id }, select: { collectedAt: true } });
        throw now?.collectedAt ? errors.orderAlreadyCollected() : errors.orderChangedUnderYou();
      }
      // Settling the last order on a table frees it for the next guest.
      await this.closeTableSessionIfFree(tx, order.tableId);
      // Money follows the drawer: a table order can be collected on any till, so
      // the shift it counts against becomes the one whose cashier took the money.
      // The table session is untouched: it only groups orders per table per shift.
      if (order.type === 'DINE_IN') {
        // The till that tapped is the drawer, so prefer its own open shift; a
        // cashier open on one device only falls back to that shift.
        const drawer = await this.openShiftFor(restaurantId, actorUserId, deviceId, tx);
        if (drawer && drawer.id !== order.shiftId) {
          await tx.order.update({ where: { id: order.id }, data: { shiftId: drawer.id } });
        }
      }
      const row = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true, restaurant: { select: { name: true } } },
      });
      if (next !== order.status) {
        await tx.orderStatusLog.create({ data: { orderId: order.id, status: next, actorUserId } });
      }
      return row;
    });

    if (next !== order.status) {
      // Pickup closed at the till: the server queues the check for the paired printers.
      if (next === 'COMPLETED') await this.printing.enqueueOrderCheck(restaurantId, order.id);
      this.prisma.afterCommit(() => this.events.publishStatus({
        restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: next, type: order.type,
      }));
      if (!order.createdByUserId) this.notifier
        .sendOrderStatus({
          customerPhone: order.customerPhone,
          orderNumber: order.orderNumber,
          status: next,
          restaurantName: updated.restaurant.name,
        })
        .catch((e) => this.logger.warn(`Customer notification failed: ${(e as Error).message}`));
    }
    return updated;
  }


  async updateStatus(
    restaurantId: string,
    orderId: string,
    next: OrderStatus,
    actorUserId: string | null = null,
    collectedMethod: CollectedMethod | null = null,
    actorRole?: string,
    editPassword?: string,
  ) {
    const order = await this.get(restaurantId, orderId);
    // Nothing moves on a closed till: no confirming, no delivering. The order
    // waits for the next shift to open and is worked then.
    await this.assertShiftOpenFor(order);
    // Cancelling is an edit: a cashier needs the restaurant's edit password for
    // it, paid or unpaid. Taking the money and marking delivered never do.
    if (next === 'CANCELLED') await this.assertEditPassword(restaurantId, actorRole, editPassword);
    if (actorRole === 'CASHIER' && next === 'CANCELLED' && order.paymentStatus === 'PAID') throw errors.cancelPaidNeedsManager();
    if (!TRANSITIONS[order.status].includes(next)) {
      throw errors.badRequest(
        'ORDER_STATUS_INVALID',
        `Cannot move an order from ${order.status} to ${next}`,
      );
    }
    // How the cash came in is a record, not a payment: an online-paid order has
    // nothing to collect, and paymentStatus / Paymob are never touched here.
    if (collectedMethod && order.paymentMethod !== 'CASH') throw errors.collectedMethodNotAllowed();
    // A collection is recorded once. If the money is already on the order (the
    // cashier settled it at the counter, or the courier tapped twice), this write
    // moves the status and leaves that record alone instead of replacing who
    // collected it.
    const collected = collectedMethod && next === 'COMPLETED' && !order.collectedAt
      ? { collectedMethod, collectedByUserId: actorUserId, collectedAt: new Date() }
      : {};
    // The status change and its log row land together: no status without a trail.
    const updated = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version },
        data: { status: next, ...collected, version: { increment: 1 } },
      });
      // The order moved between the read and this write (a settle, an edit, the
      // other courier or cashier): refuse rather than overwrite their record.
      if (claimed.count !== 1) throw errors.orderChangedUnderYou();
      // Cancelling the last thing on a table frees it; so does settling it here.
      if (next === 'CANCELLED' || (next === 'COMPLETED' && collectedMethod)) {
        await this.closeTableSessionIfFree(tx, order.tableId);
      }
      const row = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true, restaurant: { select: { name: true } } },
      });
      await tx.orderStatusLog.create({ data: { orderId: order.id, status: next, actorUserId } });
      return row;
    });

    // Delivered (courier, cashier or manager): one check per paired printer, queued on the server.
    if (next === 'COMPLETED') await this.printing.enqueueOrderCheck(restaurantId, order.id);
    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: next, type: order.type,
    }));

    // Customer notification (WhatsApp/SMS) is best-effort: a provider
    // failure must never fail the status change itself.
    // Counter orders (keyed in by staff) send nothing to the customer.
    if (!order.createdByUserId) this.notifier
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
  /** Assigns (or, with null, unassigns) a courier on an open DELIVERY order. */
  async assignCourier(restaurantId: string, orderId: string, courierUserId: string | null, actorRole?: string, editPassword?: string) {
    const order = await this.get(restaurantId, orderId);
    // Changing the courier is an edit: same password rule as editing and cancelling.
    await this.assertEditPassword(restaurantId, actorRole, editPassword);
    if (actorRole === 'CASHIER' && order.status === 'OUT_FOR_DELIVERY') throw errors.courierLocked();
    if (order.type !== 'DELIVERY' || order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotAssignable();
    if (!courierUserId) {
      const cleared = await this.prisma.client.order.updateMany({
        where: { id: order.id, courierUserId: order.courierUserId, courierAssignedAt: order.courierAssignedAt, version: order.version },
        data: { courierUserId: null, courierAssignedAt: null, courierName: null, courierPhone: null, version: { increment: 1 } },
      });
      if (cleared.count !== 1) throw await this.courierLossCode(order.id, order.courierUserId);
      return this.prisma.client.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
    }
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      include: { user: { select: { name: true } } },
    });
    if (!member || member.role !== 'COURIER') throw errors.courierInvalid();
    const accountPhone = member.phone ? member.phone.replace(/[^0-9]/g, '') : null;
    await this.assertCourierSeat(restaurantId, courierUserId);
    // Name and phone come from the courier's own account, never typed on the order.
    // Conditional on the courier this request read: two couriers accepting at the
    // same moment cannot both win, and the loser is told instead of losing silently.
    const claimed = await this.prisma.client.order.updateMany({
      where: { id: order.id, courierUserId: order.courierUserId, courierAssignedAt: order.courierAssignedAt, version: order.version },
      data: { courierUserId, courierAssignedAt: new Date(), courierName: member.user.name, courierPhone: accountPhone || null, version: { increment: 1 } },
    });
    if (claimed.count !== 1) throw await this.courierLossCode(order.id, order.courierUserId);
    return this.prisma.client.order.findUniqueOrThrow({ where: { id: order.id }, include: { items: true } });
  }

  /**
   * The plan caps how many courier accounts may work at once. Invitations enforce
   * it going in; this enforces it on the way out, so a downgraded restaurant keeps
   * the oldest couriers in the slots and cannot put a courier past the cap to work.
   */
  async assertCourierSeat(restaurantId: string, courierUserId: string) {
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
   * Free-text courier name/phone is closed: the courier is chosen from the restaurant's
   * couriers (courier-assignment) and name and phone come from his account. Old orders
   * keep whatever was typed on them and stay readable.
   */
  /** An order whose shift is closed cannot move money or status. */
  /** The shift open on the till that is acting: its own device first, then any. */
  private async openShiftFor(
    restaurantId: string,
    userId: string,
    deviceId?: string,
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const db = 'client' in tx ? tx.client : tx;
    return (deviceId
      ? await db.shift.findFirst({ where: { restaurantId, userId, status: 'OPEN', deviceId }, select: { id: true } })
      : null)
      ?? await db.shift.findFirst({ where: { restaurantId, userId, status: 'OPEN' }, select: { id: true } });
  }

  private async assertShiftOpenFor(order: { shiftId?: string | null }) {
    if (!order.shiftId) return;
    const shift = await this.prisma.client.shift.findUnique({
      where: { id: order.shiftId }, select: { status: true },
    });
    if (!shift || shift.status === 'CLOSED') throw errors.orderShiftClosed();
  }

  /**
   * A table is free the moment nothing on it is still owed or in progress: every
   * order settled (cash collected at the till, or paid online) or cancelled. Then
   * the party's session closes, and the next guest seated at that table opens a
   * new one even inside the same shift, so two parties never share a bill.
   */
  private async closeTableSessionIfFree(
    tx: Prisma.TransactionClient,
    tableId: string | null | undefined,
  ) {
    if (!tableId) return;
    const open = await tx.tableSession.findFirst({
      where: { tableId, closedAt: null },
      select: { id: true },
      orderBy: { openedAt: 'desc' },
    });
    if (!open) return;
    // The table is free only when every order on it has been collected. One paid
    // round with another still open keeps the party seated in the same session,
    // and a completed order that was never collected keeps the table owing.
    // A cancelled order carries no money, so it does not hold the table.
    const unsettled = await tx.order.count({
      where: {
        tableId,
        sessionId: open.id,
        status: { not: 'CANCELLED' },
        NOT: owesNothingWhere,
      },
    });
    if (unsettled === 0) {
      await tx.tableSession.update({ where: { id: open.id }, data: { closedAt: new Date() } });
    }
  }

  /** A courier write that lost: taken by someone else, or the order moved. */
  private async courierLossCode(orderId: string, expectedCourierUserId: string | null) {
    const now = await this.prisma.client.order.findUnique({
      where: { id: orderId }, select: { courierUserId: true },
    });
    return now && now.courierUserId !== expectedCourierUserId ? errors.courierAlreadyTaken() : errors.orderChangedUnderYou();
  }

  async updateCourier(_restaurantId: string, _orderId: string, _name: string | null, _phone: string | null, _actorRole?: string): Promise<never> {
    throw errors.courierFromListOnly();
  }
}
