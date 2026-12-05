import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { errors } from '../common/errors';

interface DayWindow { date: string; start: Date; end: Date; timezoneOffsetMinutes: number }

/** One delivered order, as the couriers page lists it. */
interface CourierOrderRow {
  id: string;
  orderNumber: number;
  status: string;
  address: string | null;
  amountToCollect: number | null;
  collectedMethod: string | null;
  paidOnline: boolean;
  assignedAt: string | null;
  pickupAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  assignToPickupMin: number | null;
  onTheRoadMin: number | null;
  readyToDeliveredMin: number | null;
  delayed: boolean | null;
}

const minutes = (from: Date | null, to: Date | null): number | null =>
  from && to ? Math.round(((to.getTime() - from.getTime()) / 60000) * 10) / 10 : null;

const avg = (list: number[]): number | null =>
  list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null;

const median = (list: number[]): number | null => {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round((sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
};

/**
 * The owner's courier page: one local day, per courier. Every number is read
 * from the orders and their append-only status trail; a duration that cannot be
 * measured (an order from before the trail existed) comes back null rather
 * than as a guess.
 */
@Injectable()
export class CourierReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
  ) {}

  private async day(restaurantId: string, date?: string): Promise<DayWindow> {
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { timezoneOffsetMinutes: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? 120;
    const [row] = await this.adminDb.$queryRaw<{ date: string; start: Date; end: Date }[]>`
      SELECT d::text AS "date",
             (d::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((d + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end"
      FROM (SELECT COALESCE(${date ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date) AS d) s`;
    return { ...row, timezoneOffsetMinutes: offset };
  }

  /** Per courier for one day: what he delivered, what he collected, how long it took. */
  async summary(restaurantId: string, date?: string) {
    const window = await this.day(restaurantId, date);
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { courierDelayMinutes: true, currency: true },
    });
    const delayLimit = restaurant?.courierDelayMinutes ?? 45;
    const currency = restaurant?.currency ?? 'EGP';

    const members = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: 'COURIER' },
      include: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const orders = await this.prisma.client.order.findMany({
      where: {
        restaurantId,
        // One currency per report: orders taken under another currency are not
        // counted here, and never added to this day's money.
        currency,
        courierUserId: { not: null },
        OR: [
          { courierAssignedAt: { gte: window.start, lt: window.end } },
          { statusLogs: { some: { status: 'COMPLETED', at: { gte: window.start, lt: window.end } } } },
        ],
      },
      include: {
        statusLogs: { orderBy: { at: 'asc' }, select: { status: true, at: true } },
        chatMessages: { select: { side: true, at: true, hiddenAt: true } },
      },
    });

    const couriers = members.map((m) => {
      const mine = orders.filter((o) => o.courierUserId === m.userId);
      const rows = mine.map((o) => this.row(o, delayLimit));
      const delivered = rows.filter((r) => r.status === 'COMPLETED');
      const methods = new Map<string, { count: number; amount: number }>();
      for (const r of delivered) {
        if (!r.collectedMethod) continue;
        const cur = methods.get(r.collectedMethod) ?? { count: 0, amount: 0 };
        cur.count += 1;
        cur.amount = Math.round((cur.amount + (r.amountToCollect ?? 0)) * 100) / 100;
        methods.set(r.collectedMethod, cur);
      }
      const durations = (pick: (r: CourierOrderRow) => number | null) =>
        delivered.map(pick).filter((n): n is number => n !== null);
      const readyToDelivered = durations((r) => r.readyToDeliveredMin);
      const activeMinutes = delivered
        .map((r) => (r.assignedAt && r.deliveredAt
          ? (Date.parse(r.deliveredAt) - Date.parse(r.assignedAt)) / 60000
          : null))
        .filter((n): n is number => n !== null);
      const activeHours = activeMinutes.reduce((a, b) => a + b, 0) / 60;

      // Chat: his own messages, and how fast he answers the customer.
      const replies: number[] = [];
      for (const o of mine) {
        const msgs = o.chatMessages.filter((c) => !c.hiddenAt).sort((a, b) => a.at.getTime() - b.at.getTime());
        for (let i = 0; i < msgs.length; i += 1) {
          if (msgs[i].side !== 'CUSTOMER') continue;
          const answer = msgs.slice(i + 1).find((c) => c.side === 'COURIER');
          if (answer) replies.push((answer.at.getTime() - msgs[i].at.getTime()) / 60000);
        }
      }

      return {
        userId: m.userId,
        name: m.user.name,
        photoUrl: m.photoUrl ?? null,
        delivered: delivered.length,
        collected: {
          total: Math.round(delivered.reduce((sum, r) => sum + (r.collectedMethod ? (r.amountToCollect ?? 0) : 0), 0) * 100) / 100,
          methods: [...methods.entries()]
            .map(([method, v]) => ({ method, count: v.count, amount: v.amount }))
            .sort((a, b) => b.amount - a.amount),
          cashToHandIn: methods.get('CASH')?.amount ?? 0,
          paidOnline: {
            count: delivered.filter((r) => r.paidOnline).length,
            amount: Math.round(delivered.filter((r) => r.paidOnline).reduce((sum, r) => sum + (r.amountToCollect ?? 0), 0) * 100) / 100,
          },
        },
        timings: {
          assignToPickup: { average: avg(durations((r) => r.assignToPickupMin)), slowest: maxOrNull(durations((r) => r.assignToPickupMin)) },
          onTheRoad: { average: avg(durations((r) => r.onTheRoadMin)), slowest: maxOrNull(durations((r) => r.onTheRoadMin)) },
          readyToDelivered: { average: avg(readyToDelivered), slowest: maxOrNull(readyToDelivered) },
        },
        delayed: delivered.filter((r) => r.delayed === true).length,
        delayLimitMinutes: delayLimit,
        // An estimate, not a shift log: delivered orders over the time he spent
        // on them, so it reads high when he overlaps two deliveries.
        // Minutes he was actually on the road; the page hides the rate below
        // ten minutes of it, where the number is noise rather than a measure.
        activeMinutes: Math.round(activeMinutes.reduce((a, b) => a + b, 0)),
        ordersPerActiveHour: activeHours > 0 ? Math.round((delivered.length / activeHours) * 10) / 10 : null,
        cancelledAfterAssignment: rows.filter((r) => r.status === 'CANCELLED').length,
        chat: { sent: mine.reduce((n, o) => n + o.chatMessages.filter((c) => c.side === 'COURIER' && !c.hiddenAt).length, 0), medianReplyMinutes: median(replies) },
        orders: rows.sort((a, b) => (b.assignedAt ?? '').localeCompare(a.assignedAt ?? '')),
      };
    });

    const assigned = orders.filter((o) => o.courierUserId);
    return {
      date: window.date,
      timezoneOffsetMinutes: window.timezoneOffsetMinutes,
      currency: restaurant?.currency ?? 'EGP',
      delayLimitMinutes: delayLimit,
      totals: {
        couriers: members.length,
        assigned: assigned.length,
        delivered: couriers.reduce((n, c) => n + c.delivered, 0),
        collected: Math.round(couriers.reduce((n, c) => n + c.collected.total, 0) * 100) / 100,
        unassignedToday: await this.unassignedToday(restaurantId, window),
      },
      couriers,
    };
  }

  private async unassignedToday(restaurantId: string, window: DayWindow): Promise<number> {
    return this.prisma.client.order.count({
      where: {
        restaurantId,
        type: 'DELIVERY',
        courierUserId: null,
        createdAt: { gte: window.start, lt: window.end },
        status: { notIn: ['COMPLETED', 'CANCELLED'] },
      },
    });
  }

  /** One courier's orders for the day, for the drill-down list. */
  async courierOrders(restaurantId: string, courierUserId: string, date?: string) {
    const window = await this.day(restaurantId, date);
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { courierDelayMinutes: true, currency: true },
    });
    const currency = restaurant?.currency ?? 'EGP';
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      include: { user: { select: { name: true } } },
    });
    if (!member || member.role !== 'COURIER') throw errors.courierInvalid();
    const orders = await this.prisma.client.order.findMany({
      where: {
        restaurantId,
        currency,
        courierUserId,
        OR: [
          { courierAssignedAt: { gte: window.start, lt: window.end } },
          { statusLogs: { some: { status: 'COMPLETED', at: { gte: window.start, lt: window.end } } } },
        ],
      },
      include: { statusLogs: { orderBy: { at: 'asc' }, select: { status: true, at: true } } },
      orderBy: { courierAssignedAt: 'desc' },
    });
    const limit = restaurant?.courierDelayMinutes ?? 45;
    return { date: window.date, timezoneOffsetMinutes: window.timezoneOffsetMinutes, courier: { userId: member.userId, name: member.user.name }, orders: orders.map((o) => this.row(o, limit)) };
  }

  private row(
    o: {
      id: string; orderNumber: number; status: string; customerAddress: string | null;
      total: unknown; collectedMethod: string | null; paymentMethod: string; paymentStatus: string;
      courierAssignedAt: Date | null; statusLogs: { status: string; at: Date }[];
    },
    delayLimit: number,
  ): CourierOrderRow {
    const at = (status: string) => o.statusLogs.find((l) => l.status === status)?.at ?? null;
    const readyAt = at('READY');
    const pickupAt = at('OUT_FOR_DELIVERY');
    const deliveredAt = at('COMPLETED');
    const cancelledAt = at('CANCELLED');
    const readyToDeliveredMin = minutes(readyAt, deliveredAt);
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      address: o.customerAddress,
      amountToCollect: o.collectedMethod ? Number(o.total) : null,
      collectedMethod: o.collectedMethod,
      paidOnline: o.paymentMethod === 'ONLINE' && o.paymentStatus === 'PAID',
      assignedAt: o.courierAssignedAt?.toISOString() ?? null,
      pickupAt: pickupAt?.toISOString() ?? null,
      deliveredAt: deliveredAt?.toISOString() ?? null,
      cancelledAt: cancelledAt?.toISOString() ?? null,
      assignToPickupMin: minutes(o.courierAssignedAt, pickupAt),
      onTheRoadMin: minutes(pickupAt, deliveredAt),
      // A duration is only measured when the trail has both ends of it.
      readyToDeliveredMin,
      delayed: readyToDeliveredMin === null ? null : readyToDeliveredMin > delayLimit,
    };
  }
}

const maxOrNull = (list: number[]): number | null => (list.length ? Math.max(...list) : null);
