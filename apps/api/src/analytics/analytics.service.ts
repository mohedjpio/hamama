import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { IngestEventDto } from './dto/events.dto';

const ROLLUP_INTERVAL_MS = 60 * 60 * 1000;

interface TopEntry {
  id: string;
  views: number;
}

@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnalyticsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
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
   * Aggregates raw MenuEvent rows for one UTC day into DailyAnalytics
   * (one row per restaurant). Idempotent: re-running re-computes the day.
   */
  async rollupDay(day: Date): Promise<{ restaurants: number }> {
    const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const events = await this.adminDb.menuEvent.findMany({
      where: { occurredAt: { gte: start, lt: end } },
      select: { restaurantId: true, type: true, productId: true, categoryId: true, visitorKey: true },
    });

    const byRestaurant = new Map<string, typeof events>();
    for (const e of events) {
      const list = byRestaurant.get(e.restaurantId) ?? [];
      list.push(e);
      byRestaurant.set(e.restaurantId, list);
    }

    for (const [restaurantId, list] of byRestaurant) {
      await this.rollupRestaurant(restaurantId, start, list);
    }
    return { restaurants: byRestaurant.size };
  }

  /** Roll up one restaurant's raw events into its DailyAnalytics row for a day. */
  private async rollupRestaurant(
    restaurantId: string,
    start: Date,
    list: { type: string; productId: string | null; categoryId: string | null; visitorKey: string | null }[],
  ): Promise<void> {
    const menuViews = list.filter((e) => e.type === 'view').length;
    const qrScans = list.filter((e) => e.type === 'qr_scan').length;
    const visitors = new Set(list.filter((e) => e.visitorKey).map((e) => e.visitorKey));
    const topProducts = topN(list.filter((e) => e.type === 'product_view' && e.productId).map((e) => e.productId as string));
    const topCategories = topN(list.filter((e) => e.type === 'category_view' && e.categoryId).map((e) => e.categoryId as string));
    await this.adminDb.dailyAnalytics.upsert({
      where: { restaurantId_date: { restaurantId, date: start } },
      update: { menuViews, qrScans, uniqueVisitors: visitors.size, topProducts: topProducts as unknown as Prisma.InputJsonValue, topCategories: topCategories as unknown as Prisma.InputJsonValue },
      create: { restaurantId, date: start, menuViews, qrScans, uniqueVisitors: visitors.size, topProducts: topProducts as unknown as Prisma.InputJsonValue, topCategories: topCategories as unknown as Prisma.InputJsonValue },
    });
  }

  /** Dashboards read right after events land; roll up just this restaurant's
   *  today first so the owner is never looking at hour-old zeros. Idempotent. */
  private async rollupTodayFor(restaurantId: string): Promise<void> {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const events = await this.adminDb.menuEvent.findMany({
      where: { restaurantId, occurredAt: { gte: start } },
      select: { type: true, productId: true, categoryId: true, visitorKey: true },
    });
    await this.rollupRestaurant(restaurantId, start, events);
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
   * Order + revenue analytics for the owner dashboard. Revenue counts every
   * non-cancelled order at its final total (all server-side priced). Peak
   * hours are UTC (restaurants carry no timezone yet). Item names are the
   * order-time snapshots, so deleted products still read correctly.
   */
  async ordersStats(restaurantId: string, days: number) {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const restaurant = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { currency: true } });
    const orders = await this.prisma.client.order.findMany({
      where: { restaurantId, createdAt: { gte: since } },
      select: {
        status: true, type: true, total: true, createdAt: true, customerPhone: true,
        items: { select: { productName: true, quantity: true, lineTotal: true } },
      },
    });
    const counted = orders.filter((o) => o.status !== 'CANCELLED');
    const round = (n: number) => Math.round(n * 100) / 100;
    const revenue = counted.reduce((a, o) => a + Number(o.total), 0);

    const statusBreakdown: Record<string, number> = {};
    const typeBreakdown: Record<string, number> = {};
    const peak = new Array<number>(24).fill(0);
    for (const o of orders) {
      statusBreakdown[o.status] = (statusBreakdown[o.status] ?? 0) + 1;
      typeBreakdown[o.type] = (typeBreakdown[o.type] ?? 0) + 1;
      peak[o.createdAt.getUTCHours()]++;
    }

    const byDay = new Map<string, { orders: number; revenue: number }>();
    for (const o of counted) {
      const d = o.createdAt.toISOString().slice(0, 10);
      const cur = byDay.get(d) ?? { orders: 0, revenue: 0 };
      cur.orders++;
      cur.revenue += Number(o.total);
      byDay.set(d, cur);
    }
    const series: { date: string; orders: number; revenue: number }[] = [];
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
      const cur = byDay.get(d) ?? { orders: 0, revenue: 0 };
      series.push({ date: d, orders: cur.orders, revenue: round(cur.revenue) });
    }

    const perPhone = new Map<string, number>();
    for (const o of counted) perPhone.set(o.customerPhone, (perPhone.get(o.customerPhone) ?? 0) + 1);
    const customers = {
      unique: perPhone.size,
      returning: [...perPhone.values()].filter((c) => c > 1).length,
    };

    const byProduct = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const o of counted) {
      for (const it of o.items) {
        const cur = byProduct.get(it.productName) ?? { name: it.productName, quantity: 0, revenue: 0 };
        cur.quantity += it.quantity;
        cur.revenue += Number(it.lineTotal);
        byProduct.set(it.productName, cur);
      }
    }
    const topProducts = [...byProduct.values()]
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 10)
      .map((p) => ({ name: p.name, quantity: p.quantity, revenue: round(p.revenue) }));

    return {
      days,
      currency: restaurant?.currency ?? 'EGP',
      totals: {
        orders: counted.length,
        cancelled: orders.length - counted.length,
        revenue: round(revenue),
        avgOrderValue: counted.length ? round(revenue / counted.length) : 0,
      },
      statusBreakdown,
      typeBreakdown,
      peakHoursUtc: peak.map((count, hour) => ({ hour, count })),
      series,
      topProducts,
      customers,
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
