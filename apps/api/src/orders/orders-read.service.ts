import { Injectable } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { owesNothingWhere } from './table-settlement';
import { COURIER_ACTIVE, KITCHEN_STATUSES } from './order-status-rules';

/**
 * Reading orders back: the till's list and its single order, the kitchen's own
 * view with no money and no customer details, and the decoration that marks an
 * order delayed or hides a phone number a cashier may not see. Nothing here
 * writes. The mutations live in OrdersService and the edits in OrderEditsService.
 */
@Injectable()
export class OrderReadService {
  constructor(private readonly prisma: PrismaService) {}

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
}

/**
 * The kitchen's view of an order: what to cook, no money, no customer details.
 */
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
