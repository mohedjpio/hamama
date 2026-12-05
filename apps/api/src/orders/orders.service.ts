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
import { ApplyDiscountDto, EditOrderDto } from './dto/orders.dto';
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

/** Money to two places: a percentage of a bill must land on a whole piastre, never a fraction of one. */
const piastres = (n: number) => new Prisma.Decimal((Math.round(n * 100) / 100).toFixed(2));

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
  private async assertEditPassword(restaurantId: string, role: string | undefined, password?: string) {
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
  private async assertDiscountPassword(restaurantId: string, password?: string) {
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


  /**
   * Edits an open order in place. The order keeps its number, creation time and
   * shift; items, delivery and the totals are recomputed from what is saved, so
   * every report that reads orders reads the new values. One transaction writes
   * the changes and the edit-log row (who, when, field by field from -> to).
   *
   * Decisions: a delivered or cancelled order is closed (its cash and shift are
   * settled), so it cannot be edited. Once the money is paid or collected, items,
   * delivery and payment method are locked and the rest can still be corrected.
   * An order already out for delivery stays a delivery, and only a manager or the
   * owner can swap its courier (the cashier lock that already exists).
   */
  async editOrder(restaurantId: string, orderId: string, dto: EditOrderDto, actorUserId: string, actorRole?: string) {
    const order = await this.get(restaurantId, orderId);
    await this.assertEditPassword(restaurantId, actorRole, dto.editPassword);
    // A pure collection correction is not an edit of the order: the food is gone,
    // but how the money came in can still be wrong while the shift is open. Every
    // other field stays closed on a delivered or cancelled order.
    const otherFields = (['customerName', 'customerPhone', 'customerAddress', 'customerNotes', 'type',
      'deliveryZoneId', 'paymentMethod', 'courierUserId', 'items'] as const)
      .some((k) => (dto as Record<string, unknown>)[k] !== undefined);
    const correctionOnly = dto.collectedMethod !== undefined && !otherFields;
    if (!correctionOnly && (order.status === 'COMPLETED' || order.status === 'CANCELLED')) throw errors.orderNotEditable();

    const changes: { field: string; from: string; to: string }[] = [];
    const data: Prisma.OrderUpdateInput = {};
    const money = order.paymentStatus === 'PAID' || !!order.collectedMethod;
    const lineText = (l: { productName: string; variantName: string | null; quantity: number }) =>
      `${l.quantity}× ${l.productName}${l.variantName ? ` · ${l.variantName}` : ''}`;

    // plain fields
    if (dto.customerName !== undefined && dto.customerName.trim() !== order.customerName) {
      changes.push({ field: 'customerName', from: order.customerName, to: dto.customerName.trim() });
      data.customerName = dto.customerName.trim();
    }
    if (dto.customerPhone !== undefined) {
      const phone = normalizePhone(dto.customerPhone);
      if (phone.length < 8 || phone.length > 15) throw errors.badRequest('ORDER_PHONE_INVALID', 'Phone number must be 8-15 digits');
      if (phone !== order.customerPhone) {
        changes.push({ field: 'customerPhone', from: order.customerPhone, to: phone });
        data.customerPhone = phone;
      }
    }
    if (dto.customerAddress !== undefined && (dto.customerAddress.trim() || null) !== order.customerAddress) {
      changes.push({ field: 'customerAddress', from: order.customerAddress ?? '', to: dto.customerAddress.trim() });
      data.customerAddress = dto.customerAddress.trim() || null;
    }
    if (dto.customerNotes !== undefined && (dto.customerNotes.trim() || null) !== order.customerNotes) {
      changes.push({ field: 'customerNotes', from: order.customerNotes ?? '', to: dto.customerNotes.trim() });
      data.customerNotes = dto.customerNotes.trim() || null;
    }

    // items: keep a line by id (price stays as ordered), add a line by product (priced now)
    let itemsTotal = new Prisma.Decimal(order.subtotal);
    let itemsChanged = false;
    const keep: { id: string; quantity: number; lineTotal: Prisma.Decimal }[] = [];
    let newLines: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    if (dto.items) {
      const adds: NonNullable<EditOrderDto['items']> = [];
      for (const it of dto.items) {
        if (it.orderItemId) {
          const existing = order.items.find((x) => x.id === it.orderItemId);
          if (!existing) throw errors.badRequest('ORDER_ITEM_INVALID', 'That line does not belong to this order');
          keep.push({ id: existing.id, quantity: it.quantity, lineTotal: new Prisma.Decimal(existing.unitPrice).mul(it.quantity) });
        } else if (it.productId) {
          adds.push(it);
        } else {
          throw errors.badRequest('ORDER_ITEM_INVALID', 'Each line needs an existing line or a product');
        }
      }
      if (adds.length) {
        const priced = await this.publicOrders.priceItems(restaurantId, adds as never);
        newLines = priced.itemCreates;
      }
      itemsTotal = keep.reduce((a, k) => a.add(k.lineTotal), new Prisma.Decimal(0))
        .add(newLines.reduce((a, l) => a.add(l.lineTotal as Prisma.Decimal), new Prisma.Decimal(0)));
      const before = order.items.map(lineText);
      const after = [
        ...keep.map((k) => lineText({ ...order.items.find((x) => x.id === k.id)!, quantity: k.quantity })),
        ...newLines.map((l) => lineText(l as { productName: string; variantName: string | null; quantity: number })),
      ];
      itemsChanged = before.join('\n') !== after.join('\n');
      if (itemsChanged) changes.push({ field: 'items', from: before.join('\n'), to: after.join('\n') });
    }

    // delivery vs pickup, zone and fee
    const nextType = dto.type ?? order.type;
    let fee = new Prisma.Decimal(order.deliveryFee);
    let zone = order.deliveryZone;
    const typeChanged = nextType !== order.type;
    if (typeChanged && nextType === 'PICKUP' && order.status === 'OUT_FOR_DELIVERY') throw errors.orderEditTypeOnTheWay();
    if (typeChanged || dto.deliveryZoneId) {
      if (nextType === 'PICKUP') { fee = new Prisma.Decimal(0); zone = null; }
      else {
        const r = await this.publicOrders.resolveDelivery(restaurantId, 'DELIVERY', dto.deliveryZoneId, itemsTotal);
        fee = r.deliveryFee; zone = r.deliveryZoneName;
      }
    }
    if (typeChanged) {
      changes.push({ field: 'type', from: order.type, to: nextType });
      data.type = nextType;
    }
    if (zone !== order.deliveryZone || !fee.equals(order.deliveryFee)) {
      changes.push({ field: 'delivery', from: `${order.deliveryZone ?? '-'} · ${order.deliveryFee}`, to: `${zone ?? '-'} · ${fee}` });
      data.deliveryFee = fee; data.deliveryZone = zone;
    }

    // payment method
    if (dto.paymentMethod && dto.paymentMethod !== order.paymentMethod) {
      if (dto.paymentMethod === 'ONLINE') throw errors.orderEditOnlinePayment();
      changes.push({ field: 'paymentMethod', from: order.paymentMethod, to: dto.paymentMethod });
      data.paymentMethod = dto.paymentMethod;
    }

    // how the money came in. A correction, not a re-collection: it is allowed
    // only while the shift that owns the order is still open, because a closed
    // shift's cash and per-method totals are final. An order with no shift has
    // no shift totals to move, so it can be corrected at any time.
    if (dto.collectedMethod !== undefined && dto.collectedMethod !== order.collectedMethod) {
      if (order.paymentMethod !== 'CASH') throw errors.collectedMethodNotAllowed();
      if (order.shiftId) {
        const owning = await this.prisma.client.shift.findUnique({
          where: { id: order.shiftId }, select: { status: true },
        });
        if (!owning || owning.status === 'CLOSED') throw errors.orderShiftClosed();
      }
      changes.push({ field: 'collectedMethod', from: order.collectedMethod ?? '', to: dto.collectedMethod });
      data.collectedMethod = dto.collectedMethod;
    }

    // courier
    const wantCourier = dto.courierUserId;
    let courierChange: { courierUserId: string | null; courierName: string | null; courierPhone: string | null } | null = null;
    if (nextType === 'PICKUP' && order.courierUserId) {
      courierChange = { courierUserId: null, courierName: null, courierPhone: null };
    } else if (wantCourier !== undefined && wantCourier !== order.courierUserId) {
      if (actorRole === 'CASHIER' && order.status === 'OUT_FOR_DELIVERY') throw errors.courierLocked();
      if (nextType !== 'DELIVERY') throw errors.orderNotAssignable();
      if (wantCourier === null) courierChange = { courierUserId: null, courierName: null, courierPhone: null };
      else {
        const member = await this.prisma.client.restaurantMember.findUnique({
          where: { restaurantId_userId: { restaurantId, userId: wantCourier } },
          include: { user: { select: { name: true } } },
        });
        if (!member || member.role !== 'COURIER') throw errors.courierInvalid();
        await this.assertCourierSeat(restaurantId, wantCourier);
        courierChange = { courierUserId: wantCourier, courierName: member.user.name, courierPhone: member.phone ? member.phone.replace(/[^0-9]/g, '') || null : null };
      }
    }
    if (courierChange) {
      changes.push({ field: 'courier', from: order.courierName ?? '', to: courierChange.courierName ?? '' });
    }

    if (changes.length === 0) return (await this.decorate(restaurantId, [order], actorRole, actorUserId))[0];

    // Money is settled once paid or collected: items, delivery and payment method are locked then.
    const touchesMoney = itemsChanged || typeChanged || changes.some((c) => c.field === 'delivery' || c.field === 'paymentMethod');
    if (money && touchesMoney) throw errors.orderEditMoneyLocked();

    // A discount already on the order follows the new bill: a percentage is taken
    // again on the new subtotal, a fixed amount stays as it was. An edit that
    // would leave the discount bigger than the bill is refused, not silently shrunk.
    let discount = new Prisma.Decimal(order.discountAmount);
    if (order.discountKind) {
      discount = order.discountKind === 'PERCENT'
        ? piastres(Number(itemsTotal) * Number(order.discountValue ?? 0) / 100)
        : new Prisma.Decimal(order.discountValue ?? 0);
      if (discount.gt(itemsTotal.add(fee))) throw errors.orderDiscountTooLarge();
      if (!discount.equals(order.discountAmount)) {
        changes.push({ field: 'discount', from: String(order.discountAmount), to: String(discount) });
        data.discountAmount = discount;
      }
    }

    const total = itemsTotal.add(fee).sub(discount);
    if (!total.equals(order.total)) changes.push({ field: 'total', from: String(order.total), to: String(total) });
    data.subtotal = itemsTotal;
    data.total = total;
    if (courierChange) {
      data.courier = courierChange.courierUserId ? { connect: { id: courierChange.courierUserId } } : { disconnect: true };
      data.courierAssignedAt = courierChange.courierUserId ? new Date() : null;
      data.courierName = courierChange.courierName;
      data.courierPhone = courierChange.courierPhone;
    }

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (dto.items) {
        await tx.orderItem.deleteMany({ where: { orderId: order.id, id: { notIn: keep.map((k) => k.id) } } });
        for (const k of keep) await tx.orderItem.update({ where: { id: k.id }, data: { quantity: k.quantity, lineTotal: k.lineTotal } });
        for (const l of newLines) await tx.orderItem.create({ data: { ...l, order: { connect: { id: order.id } } } as never });
      }
      // Conditional on the version this edit read: if anything moved underneath
      // (another edit, a settle, a courier delivery), the whole edit is refused
      // instead of writing totals computed from a stale read.
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (claimed.count !== 1) throw errors.orderChangedUnderYou();
      await tx.orderEditLog.create({ data: { orderId: order.id, actorUserId, changes } });
    });

    // Same status, fresh content: the kitchen and the other tills reload the order.
    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: order.status, type: nextType,
    }));
    return (await this.decorate(restaurantId, [await this.get(restaurantId, order.id)], actorRole, actorUserId))[0];
  }

  /**
   * A discount at the till, as a fixed amount or a percentage of the food. It is
   * real money: the order's total drops by it, and the collected amount, the shift
   * close, the day report and the receipt all read that total, so they follow.
   * Gated exactly like editing an order: a cashier and a manager type the
   * restaurant's edit password, the owner is not asked.
   *
   * A percentage comes off the subtotal only, never the delivery fee: the courier
   * is paid for the trip whatever the guest was given off. A discount never takes
   * the total below zero (it is refused), and never lands on an order whose money
   * is already collected.
   */
  async applyDiscount(
    restaurantId: string,
    orderId: string,
    dto: ApplyDiscountDto,
    actorUserId: string,
    actorRole?: string,
  ) {
    const order = await this.get(restaurantId, orderId);
    // The discount asks everyone for the password, the owner included.
    await this.assertDiscountPassword(restaurantId, dto.editPassword);
    // The money first: a collected order is the sharper reason, whether or not its
    // status has caught up with the payment.
    if (order.collectedAt) throw errors.orderAlreadyCollected();
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotEditable();

    // A preset carries its own kind and value; the manual fields stay for when no
    // preset fits. The preset's name is copied onto the order, so renaming it
    // later never rewrites what this order says.
    let kind: 'AMOUNT' | 'PERCENT';
    let value: Prisma.Decimal;
    let preset: { id: string; name: string } | null = null;
    if (dto.presetId) {
      const p = await this.prisma.client.discountPreset.findFirst({ where: { id: dto.presetId, restaurantId } });
      if (!p) throw errors.discountPresetNotFound();
      if (!p.isActive) throw errors.discountPresetInactive();
      kind = p.kind === 'PERCENT' ? 'PERCENT' : 'AMOUNT';
      value = new Prisma.Decimal(p.value);
      preset = { id: p.id, name: p.name };
    } else {
      if (dto.kind === undefined || dto.value === undefined) throw errors.orderDiscountInvalid();
      kind = dto.kind;
      value = new Prisma.Decimal(dto.value.toFixed(2));
    }
    if (value.lte(0)) throw errors.orderDiscountInvalid();
    if (kind === 'PERCENT' && value.gt(100)) throw errors.orderDiscountInvalid();

    const subtotal = new Prisma.Decimal(order.subtotal);
    const fee = new Prisma.Decimal(order.deliveryFee);
    const discount = kind === 'PERCENT' ? piastres(Number(subtotal) * Number(value) / 100) : value;
    if (discount.gt(subtotal.add(fee))) throw errors.orderDiscountTooLarge();
    const total = subtotal.add(fee).sub(discount);

    const before = order.discountAmount.gt(0) ? `${order.discountKind} ${order.discountValue}` : '';
    // Enough for the entry to stand on its own: what the total was, what kind of
    // discount and how much, what the total became, and whether the password was used.
    const changes = [
      { field: 'discount', from: before, to: `${kind} ${value}` },
      ...(preset ? [{ field: 'discountPreset', from: order.discountPresetName ?? '', to: preset.name }] : []),
      { field: 'total', from: String(order.total), to: String(total) },
      { field: 'discountPassword', from: '', to: 'used' },
    ];

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Conditional on the version this discount read, and on the money still
      // being uncollected: a settle that landed in between wins and this is refused.
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version, collectedAt: null },
        data: {
          discountAmount: discount, discountKind: kind, discountValue: value,
          discountReason: dto.reason?.trim() || null,
          discountPresetId: preset?.id ?? null, discountPresetName: preset?.name ?? null,
          discountedByUserId: actorUserId, discountedAt: new Date(),
          total, version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) {
        const now = await tx.order.findUnique({ where: { id: order.id }, select: { collectedAt: true } });
        throw now?.collectedAt ? errors.orderAlreadyCollected() : errors.orderChangedUnderYou();
      }
      await tx.orderEditLog.create({ data: { orderId: order.id, actorUserId, changes } });
    });

    // Same status, new money: the other tills reload the order and its new total.
    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: order.status, type: order.type,
    }));
    return (await this.decorate(restaurantId, [await this.get(restaurantId, order.id)], actorRole, actorUserId))[0];
  }

  /**
   * Taking a discount back off an order: the total returns to subtotal + fee and
   * every report follows it back. Same gate and the same log entry as applying
   * one, so a wrong discount is undoable at the till instead of only replaceable.
   * An order with no discount is left exactly as it is.
   */
  async removeDiscount(
    restaurantId: string,
    orderId: string,
    actorUserId: string,
    actorRole?: string,
    editPassword?: string,
  ) {
    const order = await this.get(restaurantId, orderId);
    // Same tightening as applying one: everyone types the password, the owner too.
    await this.assertDiscountPassword(restaurantId, editPassword);
    if (order.collectedAt) throw errors.orderAlreadyCollected();
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotEditable();
    // Nothing to take off: say nothing changed rather than write an empty edit.
    if (!order.discountKind && !new Prisma.Decimal(order.discountAmount).gt(0)) {
      return (await this.decorate(restaurantId, [order], actorRole, actorUserId))[0];
    }

    const total = new Prisma.Decimal(order.subtotal).add(new Prisma.Decimal(order.deliveryFee));
    const before = order.discountAmount.gt(0) ? `${order.discountKind} ${order.discountValue}` : '';
    const changes = [
      { field: 'discount', from: before, to: '' },
      ...(order.discountPresetName ? [{ field: 'discountPreset', from: order.discountPresetName, to: '' }] : []),
      { field: 'total', from: String(order.total), to: String(total) },
      { field: 'discountPassword', from: '', to: 'used' },
    ];

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version, collectedAt: null },
        data: {
          discountAmount: new Prisma.Decimal(0), discountKind: null, discountValue: null,
          discountReason: null, discountPresetId: null, discountPresetName: null,
          discountedByUserId: null, discountedAt: null,
          total, version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) {
        const now = await tx.order.findUnique({ where: { id: order.id }, select: { collectedAt: true } });
        throw now?.collectedAt ? errors.orderAlreadyCollected() : errors.orderChangedUnderYou();
      }
      await tx.orderEditLog.create({ data: { orderId: order.id, actorUserId, changes } });
    });

    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: order.status, type: order.type,
    }));
    return (await this.decorate(restaurantId, [await this.get(restaurantId, order.id)], actorRole, actorUserId))[0];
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
      where: { id: restaurantId }, select: { timezoneOffsetMinutes: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? 120;
    const [window] = await this.adminDb.$queryRaw<{ start: Date; end: Date }[]>`
      SELECT (d::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((d + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end"
      FROM (SELECT (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date AS d) s`;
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

/**
 * What a courier may see of an order. No prices on the items, the customer's
 * first name only, and the phone only while the order is his to work.
 */
function courierView(order: {
  id: string; orderNumber: number; status: OrderStatus; type: 'DELIVERY' | 'PICKUP' | 'DINE_IN';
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
