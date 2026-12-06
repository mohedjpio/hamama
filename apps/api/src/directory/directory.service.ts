import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { isOpenAt } from '../common/opening-hours';
import type { OpeningHours } from '../common/opening-hours';
import { normalizeArabic, searchVariants } from './arabic-search';

export interface DirectoryQuery {
  q?: string;
  area?: string;
  cuisine?: string;
  page?: number;
  pageSize?: number;
}

export interface DirectoryItem {
  id: string;
  slug: string;
  name: string;
  nameEn: string | null;
  logoUrl: string | null;
  cuisine: string | null;
  area: string | null;
  isOpenNow: boolean;
  menuPath: string;
}

const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 48;

/**
 * The public directory: every restaurant that is actually serving — a published
 * menu and a subscription that has not lapsed — with its own name, logo, cuisine
 * and area, and an Arabic search that reaches into the dishes on its menu.
 *
 * Cross-tenant by nature, so it reads through the bypass client and every row
 * that leaves it has passed the eligibility rule in SQL.
 */
@Injectable()
export class DirectoryService {
  constructor(private readonly adminDb: AdminPrismaService) {}

  async list(query: DirectoryQuery) {
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(query.pageSize ?? DEFAULT_PAGE_SIZE)));
    const offset = (page - 1) * pageSize;

    const variants = query.q?.trim() ? searchVariants(query.q) : [];
    const patterns = variants.map((v) => `%${v}%`);
    const area = query.area?.trim() ? normalizeArabic(query.area) : null;
    const cuisine = query.cuisine?.trim() ? normalizeArabic(query.cuisine) : null;

    // The search clause, built once: a restaurant matches when its own name (in
    // either language), a dish on its published menu, or a category name carries
    // one of the spellings. Each pattern is its own LIKE so the trigram indexes
    // can answer them.
    const search = patterns.length
      ? Prisma.sql`AND (
          ${Prisma.join(patterns.map((p) => Prisma.sql`hamama_norm(r.name) LIKE ${p}`), ' OR ')}
          OR ${Prisma.join(patterns.map((p) => Prisma.sql`hamama_norm(coalesce(r."nameEn", '')) LIKE ${p}`), ' OR ')}
          OR EXISTS (
            SELECT 1 FROM "Product" p
            WHERE p."restaurantId" = r.id AND p."isAvailable"
              AND (${Prisma.join(patterns.map((p) => Prisma.sql`hamama_norm(p.name) LIKE ${p}`), ' OR ')})
          )
          OR EXISTS (
            SELECT 1 FROM "Category" c JOIN "Menu" mc ON mc.id = c."menuId" AND mc."restaurantId" = c."restaurantId"
            WHERE c."restaurantId" = r.id AND c."isActive" AND mc.status = 'PUBLISHED'
              AND (${Prisma.join(patterns.map((p) => Prisma.sql`hamama_norm(c.name) LIKE ${p}`), ' OR ')})
          )
        )`
      : Prisma.empty;

    const rows = await this.adminDb.$queryRaw<Array<{
      id: string; slug: string; name: string; nameEn: string | null; logoUrl: string | null;
      cuisine: string | null; area: string | null; openingHours: unknown; tz: number; total: bigint;
    }>>(Prisma.sql`
      SELECT r.id, r.slug, r.name, r."nameEn", s."logoUrl", r.cuisine, r.area, s."openingHours",
             r."timezoneOffsetMinutes" AS tz, count(*) OVER () AS total
      FROM "Restaurant" r
      LEFT JOIN "RestaurantSetting" s ON s."restaurantId" = r.id
      LEFT JOIN LATERAL (
        SELECT sub.status, sub."currentPeriodEnd" FROM "Subscription" sub
        WHERE sub."restaurantId" = r.id ORDER BY sub."createdAt" DESC LIMIT 1
      ) sub ON true
      WHERE EXISTS (SELECT 1 FROM "Menu" m WHERE m."restaurantId" = r.id AND m.status = 'PUBLISHED')
        AND (sub.status IS NULL OR sub.status IN ('TRIAL', 'ACTIVE', 'PAST_DUE')
             OR (sub.status = 'CANCELLED' AND sub."currentPeriodEnd" > now()))
        ${area ? Prisma.sql`AND hamama_norm(coalesce(r.area, '')) = ${area}` : Prisma.empty}
        ${cuisine ? Prisma.sql`AND hamama_norm(coalesce(r.cuisine, '')) = ${cuisine}` : Prisma.empty}
        ${search}
      ORDER BY r.name ASC, r.id ASC
      LIMIT ${pageSize} OFFSET ${offset}
    `);

    const total = rows.length ? Number(rows[0].total) : 0;
    const now = new Date();
    const items: DirectoryItem[] = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      nameEn: r.nameEn,
      logoUrl: r.logoUrl,
      cuisine: r.cuisine,
      area: r.area,
      isOpenNow: isOpenAt((r.openingHours as OpeningHours | null) ?? null, now, r.tz),
      menuPath: `/m/${r.slug}`,
    }));

    // Filter choices come from the restaurants that are actually listed, so the
    // page never offers an area with nothing behind it.
    const facets = await this.adminDb.$queryRaw<Array<{ area: string | null; cuisine: string | null }>>(Prisma.sql`
      SELECT DISTINCT r.area, r.cuisine
      FROM "Restaurant" r
      LEFT JOIN LATERAL (
        SELECT sub.status, sub."currentPeriodEnd" FROM "Subscription" sub
        WHERE sub."restaurantId" = r.id ORDER BY sub."createdAt" DESC LIMIT 1
      ) sub ON true
      WHERE EXISTS (SELECT 1 FROM "Menu" m WHERE m."restaurantId" = r.id AND m.status = 'PUBLISHED')
        AND (sub.status IS NULL OR sub.status IN ('TRIAL', 'ACTIVE', 'PAST_DUE')
             OR (sub.status = 'CANCELLED' AND sub."currentPeriodEnd" > now()))
    `);

    const uniq = (values: (string | null)[]) =>
      [...new Set(values.filter((v): v is string => !!v && v.trim().length > 0))].sort();

    return {
      items,
      total,
      page,
      pageSize,
      hasMore: offset + items.length < total,
      areas: uniq(facets.map((f) => f.area)),
      cuisines: uniq(facets.map((f) => f.cuisine)),
    };
  }
}
