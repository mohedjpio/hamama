import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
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

  constructor(private readonly prisma: PrismaService) {}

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
    const restaurant = await this.prisma.restaurant.findUnique({ where: { slug }, select: { id: true } });
    if (!restaurant) throw errors.publicMenuNotFound();
    const menu = await this.prisma.menu.findFirst({
      where: { restaurantId: restaurant.id, status: 'PUBLISHED' },
      select: { id: true },
    });
    if (!menu) throw errors.publicMenuNotFound();

    if (dto.productId) {
      const product = await this.prisma.product.findFirst({
        where: { id: dto.productId, restaurantId: restaurant.id },
        select: { id: true },
      });
      if (!product) throw errors.productNotFound();
    }
    if (dto.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: dto.categoryId, restaurantId: restaurant.id },
        select: { id: true },
      });
      if (!category) throw errors.categoryNotFound();
    }

    await this.prisma.menuEvent.create({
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
  }

  /**
   * Aggregates raw MenuEvent rows for one UTC day into DailyAnalytics
   * (one row per restaurant). Idempotent: re-running re-computes the day.
   */
  async rollupDay(day: Date): Promise<{ restaurants: number }> {
    const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()));
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const events = await this.prisma.menuEvent.findMany({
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
    await this.prisma.dailyAnalytics.upsert({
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
    const events = await this.prisma.menuEvent.findMany({
      where: { restaurantId, occurredAt: { gte: start } },
      select: { type: true, productId: true, categoryId: true, visitorKey: true },
    });
    await this.rollupRestaurant(restaurantId, start, events);
  }

  /** Dashboard overview: per-day series + totals for the last `days` days. */
  async overview(restaurantId: string, days: number) {
    await this.rollupTodayFor(restaurantId);
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const rows = await this.prisma.dailyAnalytics.findMany({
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
    const rows = await this.prisma.dailyAnalytics.findMany({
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
        const products = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
        for (const p of products) names.set(p.id, p.name);
      } else {
        const categories = await this.prisma.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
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
