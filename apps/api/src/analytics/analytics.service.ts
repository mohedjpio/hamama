import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CollectedMethod, Prisma } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService } from '../cache/cache.service';
import { errors } from '../common/errors';
import { IngestEventDto } from './dto/events.dto';

const ROLLUP_INTERVAL_MS = 60 * 60 * 1000;

/** Owner order/revenue stats: heavy aggregate, safe to serve slightly stale. */
export const ORDERS_STATS_KEY = (restaurantId: string, days: number) => `analytics:orders:${restaurantId}:${days}`;
export const ORDERS_STATS_TTL_MS = Number(process.env.ORDERS_STATS_CACHE_TTL_MS ?? 45_000);

/** Money that came in on one local day, split by how it was collected. */
export interface CurrencyLine {
  currency: string;
  sales: number;
  orders: number;
  avgOrderValue: number;
  byMethod: { method: string; count: number; amount: number }[];
  byType: { type: string; count: number; amount: number }[];
}

export interface CurrenciesBreakdown {
  period: { kind: string; from: string; to: string };
  /** One line per currency. There is deliberately no combined total. */
  currencies: CurrencyLine[];
}

export interface CollectedReport {
  date: string;
  /** Minutes east of UTC the day was cut in. */
  timezoneOffsetMinutes: number;
  currency: string;
  methods: { method: CollectedMethod; count: number; amount: number }[];
  totalCollected: number;
  paidOnline: { count: number; amount: number };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The offset a restaurant falls back to when it has none stored (Cairo, +2h). */
const DEFAULT_OFFSET = 120;

/** End-of-day money for one local day: the cashier's "إحصائيات" tab. */
export interface DayReport {
  date: string;
  timezoneOffsetMinutes: number;
  currency: string;
  orders: number;
  amount: number;
  /** Every channel that took money, DINE_IN included, so the rows add up to `amount`. */
  byType: { type: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number }[];
  /** Delivery / table / counter split. Manager and owner only: absent for a cashier. */
  channels?: { channel: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number; share: number }[];
  byMethod: { method: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE'; count: number; amount: number }[];
}

/** What sold today, per item: the cashier's "إحصائيات الأصناف" tab. */
export interface ItemsReport {
  date: string;
  timezoneOffsetMinutes: number;
  currency: string;
  items: { name: string; variant: string | null; quantity: number; amount: number }[];
  totalQuantity: number;
  totalAmount: number;
  /** Delivery fees for the same orders: money that is not any item's, kept apart so the page reconciles. */
  deliveryFees: { count: number; amount: number };
  /** Money given off at the till that day, so the grand total matches what was collected. */
  discounts: number;
  grandTotal: number;
}


/** The dashboard contract for GET /restaurants/:id/analytics/orders. */
export interface OrdersStats {
  days: number;
  /** Minutes east of UTC the hours and days are bucketed in. */
  timezoneOffsetMinutes?: number;
  currency: string;
  totals: { orders: number; cancelled: number; revenue: number; avgOrderValue: number };
  statusBreakdown: Record<string, number>;
  typeBreakdown: Record<string, number>;
  peakHours: { hour: number; count: number }[];
  series: { date: string; orders: number; revenue: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
  customers: { unique: number; returning: number };
}

interface TopEntry {
  id: string;
  views: number;
}

/** Calendar date (YYYY-MM-DD) of an instant at a fixed offset in minutes east
 *  of UTC: shift the instant, then read the UTC date. No zone name involved. */
function localDateStr(instant: Date, offsetMinutes: number): string {
  const shifted = new Date(instant.getTime() + offsetMinutes * 60_000);
  return shifted.toISOString().slice(0, 10);
}

@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnalyticsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly cache: CacheService,
  ) {}

  onModuleInit(): void {
    // Real timer only outside tests; tests call rollupDay() explicitly.
    if (process.env.NODE_ENV !== 'test') {
      this.timer = setInterval(() => {
        void this.rollupDay(new Date()).catch((e) => this.logger.error(`analytics rollup failed: ${e}`));
      }, ROLLUP_INTERVAL_MS);
      this.timer.unref?.();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Records one public menu event. Mirrors the public menu's 404 semantics. */
  async ingest(slug: string, dto: IngestEventDto): Promise<{ recorded: boolean }> {
    const restaurant = await this.adminDb.restaurant.findUnique({ where: { slug }, select: { id: true } });
    if (!restaurant) throw errors.publicMenuNotFound();
    return this.prisma.withTenant(restaurant.id, async () => {
    const menu = await this.prisma.client.menu.findFirst({
      where: { restaurantId: restaurant.id, status: 'PUBLISHED' },
      select: { id: true },
    });
    if (!menu) throw errors.publicMenuNotFound();

    if (dto.productId) {
      const product = await this.prisma.client.product.findFirst({
        where: { id: dto.productId, restaurantId: restaurant.id },
        select: { id: true },
      });
      if (!product) throw errors.productNotFound();
    }
    if (dto.categoryId) {
      const category = await this.prisma.client.category.findFirst({
        where: { id: dto.categoryId, restaurantId: restaurant.id },
        select: { id: true },
      });
      if (!category) throw errors.categoryNotFound();
    }

    await this.prisma.client.menuEvent.create({
      data: {
        restaurantId: restaurant.id,
        menuId: menu.id,
        type: dto.type,
        productId: dto.productId ?? null,
        categoryId: dto.categoryId ?? null,
        deviceType: dto.deviceType ?? null,
        visitorKey: dto.visitorKey ?? null,
      },
    });
    return { recorded: true };
    });
  }

  /**
   * Aggregates raw MenuEvent rows for one restaurant-local day into
   * DailyAnalytics (one row per restaurant). Idempotent: re-running
   * re-computes the day. Each restaurant's day window is computed at its own
   * stored offset; the stored date is that local date at UTC midnight.
   */
  async rollupDay(day: Date): Promise<{ restaurants: number }> {
    const restaurants = await this.adminDb.restaurant.findMany({ select: { id: true, timezoneOffsetMinutes: true } });
    const byOffset = new Map<number, string[]>();
    for (const r of restaurants) {
      const ids = byOffset.get(r.timezoneOffsetMinutes) ?? [];
      ids.push(r.id);
      byOffset.set(r.timezoneOffsetMinutes, ids);
    }

    let rolledUp = 0;
    for (const [offset, ids] of byOffset) {
      const { start, end, key } = await this.localDayWindow(day, offset);
      const events = await this.adminDb.menuEvent.findMany({
        where: { restaurantId: { in: ids }, occurredAt: { gte: start, lt: end } },
        select: { restaurantId: true, type: true, productId: true, categoryId: true, visitorKey: true },
      });
      const byRestaurant = new Map<string, typeof events>();
      for (const e of events) {
        const list = byRestaurant.get(e.restaurantId) ?? [];
        list.push(e);
        byRestaurant.set(e.restaurantId, list);
      }
      for (const [restaurantId, list] of byRestaurant) {
        await this.rollupRestaurant(restaurantId, key, list);
      }
      rolledUp += byRestaurant.size;
    }
    return { restaurants: rolledUp };
  }

  /** UTC window [start, end) of the calendar day containing `instant` at a
   *  fixed offset, plus the storage key (that local date at UTC midnight).
   *  Computed in Postgres: AT TIME ZONE with an interval is a plain shift. */
  private async localDayWindow(instant: Date, offset: number): Promise<{ start: Date; end: Date; key: Date }> {
    const [row] = await this.adminDb.$queryRaw<{ start: Date; end: Date; key: Date }[]>`
      SELECT (d::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((d + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end",
             d::timestamp AT TIME ZONE 'UTC' AS "key"
      FROM (SELECT to_char(${instant}::timestamptz AT TIME ZONE make_interval(mins => ${offset}::int), 'YYYY-MM-DD')::date AS d) s`;
    return row;
  }

  /** Roll up one restaurant's raw events into its DailyAnalytics row for a day. */
  private async rollupRestaurant(
    restaurantId: string,
    dateKey: Date,
    list: { type: string; productId: string | null; categoryId: string | null; visitorKey: string | null }[],
  ): Promise<void> {
    const menuViews = list.filter((e) => e.type === 'view').length;
    const qrScans = list.filter((e) => e.type === 'qr_scan').length;
    const visitors = new Set(list.filter((e) => e.visitorKey).map((e) => e.visitorKey));
    const topProducts = topN(list.filter((e) => e.type === 'product_view' && e.productId).map((e) => e.productId as string));
    const topCategories = topN(list.filter((e) => e.type === 'category_view' && e.categoryId).map((e) => e.categoryId as string));
    await this.adminDb.dailyAnalytics.upsert({
      where: { restaurantId_date: { restaurantId, date: dateKey } },
      update: { menuViews, qrScans, uniqueVisitors: visitors.size, topProducts: topProducts as unknown as Prisma.InputJsonValue, topCategories: topCategories as unknown as Prisma.InputJsonValue },
      create: { restaurantId, date: dateKey, menuViews, qrScans, uniqueVisitors: visitors.size, topProducts: topProducts as unknown as Prisma.InputJsonValue, topCategories: topCategories as unknown as Prisma.InputJsonValue },
    });
  }

  /** Dashboards read right after events land; roll up just this restaurant's
   *  today first so the owner is never looking at hour-old zeros. Idempotent. */
  private async rollupTodayFor(restaurantId: string): Promise<void> {
    const restaurant = await this.adminDb.restaurant.findUnique({ where: { id: restaurantId }, select: { timezoneOffsetMinutes: true } });
    const { start, key } = await this.localDayWindow(new Date(), restaurant?.timezoneOffsetMinutes ?? DEFAULT_OFFSET);
    const events = await this.adminDb.menuEvent.findMany({
      where: { restaurantId, occurredAt: { gte: start } },
      select: { type: true, productId: true, categoryId: true, visitorKey: true },
    });
    await this.rollupRestaurant(restaurantId, key, events);
  }

  /** Dashboard overview: per-day series + totals for the last `days` days. */
  async overview(restaurantId: string, days: number) {
    await this.rollupTodayFor(restaurantId);
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const rows = await this.prisma.client.dailyAnalytics.findMany({
      where: { restaurantId, date: { gte: since } },
      orderBy: { date: 'asc' },
    });
    return {
      days,
      totals: {
        menuViews: rows.reduce((a, r) => a + r.menuViews, 0),
        qrScans: rows.reduce((a, r) => a + r.qrScans, 0),
        uniqueVisitors: rows.reduce((a, r) => a + r.uniqueVisitors, 0),
      },
      series: rows.map((r) => ({
        date: r.date.toISOString().slice(0, 10),
        menuViews: r.menuViews,
        qrScans: r.qrScans,
        uniqueVisitors: r.uniqueVisitors,
      })),
    };
  }

  /**
   * How the money came in on one local day: count and amount per collected
   * method, plus the online-paid orders that carry no collected method. Own
   * query on purpose, deliberately uncached, so it never reads or writes the
   * 45s orders-stats cache and always reflects the latest delivery.
   */
  async collectedByMethod(restaurantId: string, date?: string, onlyUserId?: string): Promise<CollectedReport> {
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { timezoneOffsetMinutes: true, currency: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? DEFAULT_OFFSET;
    const [window] = await this.adminDb.$queryRaw<{ date: string; start: Date; end: Date }[]>`
      SELECT d::text AS "date",
             (d::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((d + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end"
      FROM (SELECT COALESCE(${date ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date) AS d) s`;

    const currency = restaurant?.currency ?? 'EGP';
    const where = {
      restaurantId,
      // Scoped to the currency the restaurant runs on now. Orders taken under an
      // older currency keep their own currency on the row; they are not summed
      // into this figure, because two currencies never add up to one number.
      currency,
      status: 'COMPLETED' as const,
      collectedAt: { gte: window.start, lt: window.end },
      ...(onlyUserId ? { collectedByUserId: onlyUserId } : {}),
    };
    const [grouped, online] = await Promise.all([
      this.prisma.client.order.groupBy({
        by: ['collectedMethod'],
        where: { ...where, collectedMethod: { not: null } },
        _count: { _all: true },
        _sum: { total: true },
      }),
      // A per-user view is about cash this user collected; online payments are nobody's cash.
      onlyUserId ? Promise.resolve({ _count: { _all: 0 }, _sum: { total: null } }) : this.prisma.client.order.aggregate({
        where: { restaurantId, currency, status: 'COMPLETED', paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: { gte: window.start, lt: window.end } },
        _count: { _all: true },
        _sum: { total: true },
      }),
    ]);

    const methods = grouped
      .filter((g) => g.collectedMethod)
      .map((g) => ({
        method: g.collectedMethod as CollectedMethod,
        count: g._count._all,
        amount: round2(Number(g._sum.total ?? 0)),
      }))
      .sort((a, b) => b.amount - a.amount);
    return {
      date: window.date,
      timezoneOffsetMinutes: offset,
      currency: restaurant?.currency ?? 'EGP',
      methods,
      totalCollected: round2(methods.reduce((sum, m) => sum + m.amount, 0)),
      paidOnline: {
        count: online._count._all,
        amount: round2(Number(online._sum.total ?? 0)),
      },
    };
  }

  /**
   * Money for one local day, split by order type and by how it was paid. The
   * cashier's end-of-day tab reads this. Own query, deliberately uncached, so
   * it never touches the 45s orders-stats cache.
   */
  async dayReport(restaurantId: string, date?: string, role?: string): Promise<DayReport> {
    const manager = role === undefined || role === 'OWNER' || role === 'MANAGER';
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { timezoneOffsetMinutes: true, currency: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? DEFAULT_OFFSET;
    const [window] = await this.adminDb.$queryRaw<{ date: string; start: Date; end: Date }[]>`
      SELECT d::text AS "date",
             (d::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((d + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end"
      FROM (SELECT COALESCE(${date ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date) AS d) s`;

    const [collected, online] = await Promise.all([
      this.prisma.client.order.groupBy({
        by: ['type', 'collectedMethod'],
        where: {
          restaurantId,
          // Money counts on the day it was collected, not the day the order was
          // closed: a table order is paid while the guests are still sitting, and
          // its cash must not vanish from the day until someone completes it.
          // Delivery and pickup are already completed when the cashier collects,
          // so this is the same set for them.
          status: { not: 'CANCELLED' },
          collectedMethod: { not: null },
          collectedAt: { gte: window.start, lt: window.end },
        },
        _count: { _all: true },
        _sum: { total: true },
      }),
      this.prisma.client.order.groupBy({
        by: ['type'],
        where: {
          restaurantId, paymentMethod: 'ONLINE', paymentStatus: 'PAID',
          paidAt: { gte: window.start, lt: window.end },
        },
        _count: { _all: true },
        _sum: { total: true },
      }),
    ]);

    // One row per type and method comes back, so the methods are merged here.
    const merged = new Map<DayReport['byMethod'][number]['method'], { count: number; amount: number }>();
    for (const g of collected) {
      if (!g.collectedMethod) continue;
      const cur = merged.get(g.collectedMethod) ?? { count: 0, amount: 0 };
      cur.count += g._count._all;
      cur.amount += Number(g._sum.total ?? 0);
      merged.set(g.collectedMethod, cur);
    }
    const byMethod: DayReport['byMethod'] = [...merged.entries()].map(([method, v]) => ({
      method, count: v.count, amount: round2(v.amount),
    }));
    const onlineCount = online.reduce((n, g) => n + g._count._all, 0);
    const onlineAmount = round2(online.reduce((n, g) => n + Number(g._sum.total ?? 0), 0));
    if (onlineCount) byMethod.push({ method: 'ONLINE', count: onlineCount, amount: onlineAmount });
    byMethod.sort((a, b) => b.amount - a.amount);

    // A table order's cash counts here too: every channel that took money gets a row.
    const typeTotal = (t: 'DELIVERY' | 'PICKUP' | 'DINE_IN') => {
      let count = 0;
      let amount = 0;
      for (const g of collected) if (g.type === t) { count += g._count._all; amount += Number(g._sum.total ?? 0); }
      for (const g of online) if (g.type === t) { count += g._count._all; amount += Number(g._sum.total ?? 0); }
      return { type: t, count, amount: round2(amount) };
    };
    const byType = [typeTotal('DELIVERY'), typeTotal('PICKUP'), typeTotal('DINE_IN')];
    const amount = round2(byMethod.reduce((n, m) => n + m.amount, 0));
    const channels = byType.map((t) => ({
      channel: t.type,
      count: t.count,
      amount: t.amount,
      share: amount > 0 ? round2((t.amount / amount) * 100) : 0,
    }));

    return {
      date: window.date,
      timezoneOffsetMinutes: offset,
      currency: restaurant?.currency ?? 'EGP',
      orders: byType.reduce((n, t) => n + t.count, 0),
      amount,
      byType,
      byMethod,
      // The channel breakdown is the owner's and the manager's, not the cashier's.
      ...(manager ? { channels } : {}),
    };
  }

  /**
   * What sold today, per item (name and variant as snapshotted on the order).
   * Counts money that actually came in: delivered orders with a recorded
   * collection, plus orders paid online today. Uncached, same reason as above.
   */
  async itemsReport(restaurantId: string, date?: string): Promise<ItemsReport> {
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { timezoneOffsetMinutes: true, currency: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? DEFAULT_OFFSET;
    const [window] = await this.adminDb.$queryRaw<{ date: string; start: Date; end: Date }[]>`
      SELECT d::text AS "date",
             (d::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((d + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end"
      FROM (SELECT COALESCE(${date ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date) AS d) s`;

    const fees = await this.prisma.client.order.aggregate({
      where: {
        restaurantId,
        OR: [
          { status: 'COMPLETED', collectedAt: { gte: window.start, lt: window.end } },
          { paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: { gte: window.start, lt: window.end } },
        ],
        deliveryFee: { gt: 0 },
      },
      _count: { _all: true },
      _sum: { deliveryFee: true },
    });

    const grouped = await this.prisma.client.orderItem.groupBy({
      by: ['productName', 'variantName'],
      where: {
        order: {
          restaurantId,
          OR: [
            { status: 'COMPLETED', collectedAt: { gte: window.start, lt: window.end } },
            { paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: { gte: window.start, lt: window.end } },
          ],
        },
      },
      _sum: { quantity: true, lineTotal: true },
    });

    const items = grouped
      .map((g) => ({
        name: g.productName,
        variant: g.variantName,
        quantity: g._sum.quantity ?? 0,
        amount: round2(Number(g._sum.lineTotal ?? 0)),
      }))
      .sort((a, b) => b.quantity - a.quantity || b.amount - a.amount);

    const totalAmount = round2(items.reduce((n, i) => n + i.amount, 0));
    const deliveryFees = { count: fees._count._all, amount: round2(Number(fees._sum.deliveryFee ?? 0)) };
    const discounts = await this.prisma.client.order.aggregate({
      where: {
        restaurantId,
        OR: [
          { status: 'COMPLETED', collectedAt: { gte: window.start, lt: window.end } },
          { paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: { gte: window.start, lt: window.end } },
        ],
      },
      _sum: { discountAmount: true },
    });
    const discountTotal = round2(Number(discounts._sum.discountAmount ?? 0));
    return {
      date: window.date,
      timezoneOffsetMinutes: offset,
      currency: restaurant?.currency ?? 'EGP',
      items,
      totalQuantity: items.reduce((n, i) => n + i.quantity, 0),
      totalAmount,
      deliveryFees,
      discounts: discountTotal,
      grandTotal: round2(totalAmount + deliveryFees.amount - discountTotal),
    };
  }

  /**
   * Order + revenue analytics for the owner dashboard. Revenue counts every
   * non-cancelled order at its final total (all server-side priced). Peak
   * hours and day series bucket in the restaurant's IANA timezone. Item names
   * are the order-time snapshots, so deleted products still read correctly.
   */
  async ordersStats(restaurantId: string, days: number): Promise<OrdersStats> {
    const key = ORDERS_STATS_KEY(restaurantId, days);
    const cached = await this.cache.get<OrdersStats>(key);
    if (cached) return cached;
    const stats = await this.computeOrdersStats(restaurantId, days);
    await this.cache.set(key, stats, ORDERS_STATS_TTL_MS);
    return stats;
  }

  /**
   * Order + revenue analytics for the owner dashboard. Revenue counts every
   * non-cancelled order at its final total (all server-side priced). Peak
   * hours and day series bucket in the restaurant's IANA timezone. Item names
   * are the order-time snapshots, so deleted products still read correctly.
   *
   * Aggregation happens in Postgres (GROUP BY), not in Node: the earlier
   * implementation loaded every order in the window with its items and summed
   * them in JavaScript, which cost ~1s at 16k orders and returned 500s under
   * concurrent owners. The response shape is unchanged.
   */
  /**
   * The dashboard's currency analysis: one line per currency that has orders on
   * record, and never a combined figure. Two currencies are two kinds of money;
   * adding them produces a number that means nothing, so the lines stay apart
   * and each carries its own label, taken from the currency stored on the
   * orders themselves rather than from the restaurant's current setting.
   *
   * The window is the restaurant's own calendar: today, this week (from Monday)
   * or this month, or an explicit from/to range.
   */
  async currenciesBreakdown(
    restaurantId: string,
    period: 'today' | 'week' | 'month' | 'custom' = 'today',
    from?: string,
    to?: string,
  ): Promise<CurrenciesBreakdown> {
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId },
      select: { timezoneOffsetMinutes: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? DEFAULT_OFFSET;
    const range = this.periodRange(period, from, to, offset);
    const [window] = await this.adminDb.$queryRaw<{ start: Date; end: Date }[]>`
      SELECT (${range.from}::date::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((${range.to}::date + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end"`;

    const rows = await this.prisma.client.order.findMany({
      where: {
        restaurantId,
        createdAt: { gte: window.start, lt: window.end },
        // A cancelled order took no money and is in no total.
        status: { not: 'CANCELLED' },
      },
      select: { currency: true, total: true, type: true, paymentMethod: true, paymentStatus: true, collectedMethod: true },
    });

    const byCurrency = new Map<string, CurrencyLine>();
    for (const o of rows) {
      const line = byCurrency.get(o.currency) ?? {
        currency: o.currency, sales: 0, orders: 0, avgOrderValue: 0, byMethod: [], byType: [],
      };
      const amount = Number(o.total);
      line.sales = round2(line.sales + amount);
      line.orders += 1;
      // How the money came in: a till method when it was collected at the till,
      // ONLINE when it was paid online. An order nobody has paid yet is counted
      // in sales and in its type, but in no method.
      const method = o.paymentMethod === 'ONLINE'
        ? (o.paymentStatus === 'PAID' ? 'ONLINE' : null)
        : o.collectedMethod;
      if (method) bump(line.byMethod, 'method', method, amount);
      bump(line.byType, 'type', o.type, amount);
      byCurrency.set(o.currency, line);
    }

    const currencies = [...byCurrency.values()]
      .map((l) => ({
        ...l,
        avgOrderValue: l.orders > 0 ? round2(l.sales / l.orders) : 0,
        byMethod: l.byMethod.sort((a, b) => b.amount - a.amount),
        byType: l.byType.sort((a, b) => b.amount - a.amount),
      }))
      .sort((a, b) => b.sales - a.sales);

    return { period: { kind: period, from: range.from, to: range.to }, currencies };
  }

  /** The calendar range for a period, at the restaurant's own offset. */
  private periodRange(period: 'today' | 'week' | 'month' | 'custom', from: string | undefined, to: string | undefined, offset: number) {
    // An explicit range wins, and ?period=custom always carries one.
    if (from && to) return { from, to };
    const today = localDateStr(new Date(), offset); // YYYY-MM-DD where the restaurant is
    const d = new Date(`${today}T00:00:00Z`);
    if (period === 'week') {
      // Monday-based, the same week boundary the database uses.
      const shift = (d.getUTCDay() + 6) % 7;
      d.setUTCDate(d.getUTCDate() - shift);
    } else if (period === 'month') {
      d.setUTCDate(1);
    }
    const start = d.toISOString().slice(0, 10);
    return { from: start, to: today };
  }

  private async computeOrdersStats(restaurantId: string, days: number): Promise<OrdersStats> {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const db = this.prisma.client;
    const round = (n: number) => Math.round(n * 100) / 100;

    const restaurant = await db.restaurant.findUnique({ where: { id: restaurantId }, select: { currency: true, timezoneOffsetMinutes: true } });
    const offset = restaurant?.timezoneOffsetMinutes ?? DEFAULT_OFFSET;
    // Every figure below is one currency: orders taken under another are not
    // added to these totals.
    const currency = restaurant?.currency ?? 'EGP';
    const where = { restaurantId, currency, createdAt: { gte: since } };
    const [statusRows, typeRows, hourRows, dayRows, customerRows, productRows] = await Promise.all([
      db.order.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { total: true } }),
      db.order.groupBy({ by: ['type'], where, _count: { _all: true } }),
      db.$queryRaw<{ hour: number; count: number }[]>`
        SELECT EXTRACT(HOUR FROM ("createdAt" AT TIME ZONE make_interval(mins => ${offset}::int)))::int AS hour,
               COUNT(*)::int AS count
        FROM "Order"
        WHERE "restaurantId" = ${restaurantId}::uuid AND "currency" = ${currency} AND "createdAt" >= ${since}
        GROUP BY 1`,
      db.$queryRaw<{ date: string; orders: number; revenue: string }[]>`
        SELECT to_char("createdAt" AT TIME ZONE make_interval(mins => ${offset}::int), 'YYYY-MM-DD') AS date,
               COUNT(*) FILTER (WHERE status <> 'CANCELLED')::int AS orders,
               COALESCE(SUM(total) FILTER (WHERE status <> 'CANCELLED'), 0)::text AS revenue
        FROM "Order"
        WHERE "restaurantId" = ${restaurantId}::uuid AND "currency" = ${currency} AND "createdAt" >= ${since}
        GROUP BY 1`,
      db.$queryRaw<{ unique: number; returning: number }[]>`
        SELECT COUNT(*)::int AS unique,
               COUNT(*) FILTER (WHERE c > 1)::int AS returning
        FROM (
          SELECT "customerPhone", COUNT(*) AS c
          FROM "Order"
          WHERE "restaurantId" = ${restaurantId}::uuid AND "currency" = ${currency} AND "createdAt" >= ${since}
            AND status <> 'CANCELLED'
          GROUP BY 1
        ) t`,
      db.$queryRaw<{ name: string; quantity: number; revenue: string }[]>`
        SELECT i."productName" AS name,
               SUM(i.quantity)::int AS quantity,
               SUM(i."lineTotal")::text AS revenue
        FROM "OrderItem" i
        JOIN "Order" o ON o.id = i."orderId"
        WHERE o."restaurantId" = ${restaurantId}::uuid AND o."currency" = ${currency} AND o."createdAt" >= ${since}
          AND o.status <> 'CANCELLED'
        GROUP BY 1
        ORDER BY SUM(i.quantity) DESC, 1 ASC
        LIMIT 10`,
    ]);

    const statusBreakdown: Record<string, number> = {};
    const typeBreakdown: Record<string, number> = {};
    let counted = 0;
    let cancelled = 0;
    let revenue = 0;
    for (const row of statusRows) {
      statusBreakdown[row.status] = row._count._all;
      if (row.status === 'CANCELLED') {
        cancelled += row._count._all;
      } else {
        counted += row._count._all;
        revenue += Number(row._sum.total ?? 0);
      }
    }
    for (const row of typeRows) typeBreakdown[row.type] = row._count._all;

    const peak = new Array<number>(24).fill(0);
    for (const row of hourRows) {
      if (row.hour >= 0 && row.hour < 24) peak[row.hour] = row.count;
    }

    const byDay = new Map<string, { orders: number; revenue: number }>();
    for (const row of dayRows) byDay.set(row.date, { orders: row.orders, revenue: Number(row.revenue) });
    const series: { date: string; orders: number; revenue: number }[] = [];
    // "Today" and the series dates are calendar days at the restaurant's offset.
    const todayUtcMidnight = Date.parse(`${localDateStr(new Date(), offset)}T00:00:00Z`);
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(todayUtcMidnight - i * 86400000).toISOString().slice(0, 10);
      const cur = byDay.get(d) ?? { orders: 0, revenue: 0 };
      series.push({ date: d, orders: cur.orders, revenue: round(cur.revenue) });
    }

    return {
      days,
      timezoneOffsetMinutes: offset,
      currency: restaurant?.currency ?? 'EGP',
      totals: {
        orders: counted,
        cancelled,
        revenue: round(revenue),
        avgOrderValue: counted ? round(revenue / counted) : 0,
      },
      statusBreakdown,
      typeBreakdown,
      peakHours: peak.map((count, hour) => ({ hour, count })),
      series,
      topProducts: productRows.map((p) => ({ name: p.name, quantity: p.quantity, revenue: round(Number(p.revenue)) })),
      customers: { unique: customerRows[0]?.unique ?? 0, returning: customerRows[0]?.returning ?? 0 },
    };
  }

  /** Popular products over the period, resolved to current product names. */
  async popularProducts(restaurantId: string, days: number) {
    return this.popular(restaurantId, days, 'topProducts', 'product');
  }

  async popularCategories(restaurantId: string, days: number) {
    return this.popular(restaurantId, days, 'topCategories', 'category');
  }

  private async popular(restaurantId: string, days: number, field: 'topProducts' | 'topCategories', kind: 'product' | 'category') {
    await this.rollupTodayFor(restaurantId);
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const rows = await this.prisma.client.dailyAnalytics.findMany({
      where: { restaurantId, date: { gte: since } },
      select: { topProducts: true, topCategories: true },
    });
    const counts = new Map<string, number>();
    for (const row of rows) {
      const entries = (row[field] as unknown as TopEntry[]) ?? [];
      for (const e of entries) counts.set(e.id, (counts.get(e.id) ?? 0) + e.views);
    }
    const ids = [...counts.keys()];
    const names = new Map<string, string>();
    if (ids.length) {
      if (kind === 'product') {
        const products = await this.prisma.client.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
        for (const p of products) names.set(p.id, p.name);
      } else {
        const categories = await this.prisma.client.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
        for (const c of categories) names.set(c.id, c.name);
      }
    }
    return [...counts.entries()]
      .map(([id, views]) => ({ id, name: names.get(id) ?? '(deleted)', views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10);
  }
}

function topN(ids: string[], n = 10): TopEntry[] {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()]
    .map(([id, views]) => ({ id, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, n);
}

/** Adds one order into a { method | type, count, amount } row. */
function bump<K extends string>(rows: { [P in K]: string }[] & any[], key: K, value: string, amount: number) {
  const found = rows.find((r) => r[key] === value) as any;
  if (found) {
    found.count += 1;
    found.amount = round2(found.amount + amount);
    return;
  }
  rows.push({ [key]: value, count: 1, amount: round2(amount) } as any);
}
