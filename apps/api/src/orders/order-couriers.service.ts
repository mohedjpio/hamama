import { Injectable } from '@nestjs/common';
import { CollectedMethod, OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { errors } from '../common/errors';
import { OrdersService } from './orders.service';
import { COURIER_ACTIVE } from './order-status-rules';

/**
 * The courier's own two moves. He never cancels and never touches an order
 * before the kitchen hands it over, so this is narrower than TRANSITIONS.
 */
const COURIER_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus[]>> = {
  READY: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['COMPLETED'],
};

/**
 * The courier's own side of an order: his board, his contact details, his photo
 * and the two status moves he is allowed to make. Split out of OrdersService so
 * the courier surface and the till surface can be read on their own; the rules
 * are unchanged and the status move still goes through OrdersService.updateStatus.
 */
@Injectable()
export class OrderCouriersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly orders: OrdersService,
  ) {}



  /** Couriers of this restaurant, for the cashier's picker. */
  async listCouriers(restaurantId: string) {
    const rows = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: 'COURIER' },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ userId: r.userId, name: r.user.name, email: r.user.email, photoUrl: r.photoUrl ?? null }));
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
    return this.orders.updateStatus(restaurantId, orderId, next, courierUserId, collectedMethod);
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
