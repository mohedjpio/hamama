import { isUsable } from '../billing/subscriptions.service';
import { Injectable } from '@nestjs/common';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PaymobService } from '../billing/paymob.service';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService, PUBLIC_MENU_KEY, PUBLIC_MENU_TTL_MS } from '../cache/cache.service';
import { errors } from '../common/errors';
import { isOpenAt, nextOpening } from '../common/opening-hours';
import type { NextOpening, OpeningHours } from '../common/opening-hours';

/** Same rule as billing: only these statuses keep a restaurant online. */

/**
 * Public, unauthenticated menu. One aggregate query per cold read, cached
 * per restaurant slug. Only PUBLISHED menus and only available/active
 * content leave this service; draft data is never exposed.
 */
@Injectable()
export class PublicMenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly cache: CacheService,
    private readonly paymob: PaymobService,
  ) {}

  async getBySlug(slug: string) {
    const key = PUBLIC_MENU_KEY(slug);
    const cached = await this.cache.get<unknown>(key);
    if (cached) return this.withOpenNow({ ...(cached as object), cache: 'hit' });

    // Bypass client: slug resolution happens before any tenant context exists.
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { slug },
      select: { id: true, name: true, nameEn: true, nameFr: true, description: true, descriptionEn: true, descriptionFr: true, slug: true, currency: true, locale: true, timezoneOffsetMinutes: true, settings: true,
        deliveryZones: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }], select: { id: true, name: true, fee: true, minOrder: true, etaMinutes: true } } },
    });
    if (!restaurant) throw errors.publicMenuNotFound();

    // A suspended or expired restaurant is offline for customers too, not
    // only in the builder. A missing subscription row is tolerated (legacy
    // fixtures) — an explicit unusable status is not.
    const payload = await this.prisma.withTenant(restaurant.id, async () => {
    const subscription = await this.prisma.client.subscription.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
      select: { status: true, currentPeriodEnd: true },
    });
    if (subscription && !isUsable(subscription)) throw errors.publicMenuNotFound();

    const menu = await this.prisma.client.menu.findFirst({
      where: { restaurantId: restaurant.id, status: 'PUBLISHED' },
      include: {
        theme: true,
        categories: {
          where: { isActive: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            products: {
              where: { isAvailable: true },
              orderBy: { sortOrder: 'asc' },
              include: {
                images: { orderBy: { sortOrder: 'asc' } },
                variants: { where: { isAvailable: true }, orderBy: { sortOrder: 'asc' } },
                modifierGroups: {
                  include: {
                    group: { include: { options: { where: { isAvailable: true } } } },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!menu) throw errors.publicMenuNotFound();

    return {
      restaurant: {
        name: restaurant.name,
        nameEn: restaurant.nameEn,
        nameFr: restaurant.nameFr,
        description: restaurant.description,
        descriptionEn: restaurant.descriptionEn,
        descriptionFr: restaurant.descriptionFr,
        slug: restaurant.slug,
        currency: restaurant.currency,
        locale: restaurant.locale,
        phone: restaurant.settings?.phone ?? null,
        logoUrl: restaurant.settings?.logoUrl ?? null,
        prepMinutes: restaurant.settings?.prepMinutes ?? null,
        openingHours: (restaurant.settings?.openingHours as OpeningHours | null) ?? null,
        timezoneOffsetMinutes: restaurant.timezoneOffsetMinutes,
        // Online payment is offered at checkout only when Paymob is configured.
        onlinePayment: this.paymob.configured,
        deliveryZones: restaurant.deliveryZones.map((z) => ({
          id: z.id,
          name: z.name,
          fee: String(z.fee),
          minOrder: String(z.minOrder),
          etaMinutes: z.etaMinutes,
        })),
      },
      menu: {
        id: menu.id,
        name: menu.name,
        nameEn: menu.nameEn,
        nameFr: menu.nameFr,
        publishedAt: menu.publishedAt,
        theme: menu.theme?.settings ?? null,
        categories: menu.categories.map((c) => ({
          id: c.id,
          name: c.name,
          nameEn: c.nameEn,
          nameFr: c.nameFr,
          products: c.products.map((p) => ({
            id: p.id,
            name: p.name,
            nameEn: p.nameEn,
            nameFr: p.nameFr,
            description: p.description,
            descriptionEn: p.descriptionEn,
            descriptionFr: p.descriptionFr,
            basePrice: p.basePrice,
            isAvailable: p.isAvailable,
            images: p.images.map((i) => ({ url: i.url, altText: i.altText })),
            variants: p.variants.map((v) => ({
              id: v.id, name: v.name, nameEn: v.nameEn, nameFr: v.nameFr, price: v.price,
            })),
            modifierGroups: p.modifierGroups.map((link) => ({
              id: link.group.id,
              name: link.group.name,
              nameEn: link.group.nameEn,
              nameFr: link.group.nameFr,
              minSelections: link.group.minSelections,
              maxSelections: link.group.maxSelections,
              options: link.group.options.map((o) => ({
                id: o.id, name: o.name, nameEn: o.nameEn, nameFr: o.nameFr, priceAdjustment: o.priceAdjustment,
              })),
            })),
          })),
        })),
      },
    };
    });
    await this.cache.set(key, payload, PUBLIC_MENU_TTL_MS);
    return this.withOpenNow({ ...payload, cache: 'miss' });
  }

  /** openNow changes with the clock, so it is computed on every read from
   *  the cached payload's hours+offset, never cached. The offset itself is an
   *  internal detail and is stripped from the response. */
  private withOpenNow<T extends object>(payload: T): T & { openNow: boolean; nextOpen: NextOpening | null } {
    const restaurant = (payload as { restaurant?: { openingHours?: OpeningHours | null; timezoneOffsetMinutes?: number } }).restaurant;
    const hours = restaurant?.openingHours ?? null;
    const offset = restaurant?.timezoneOffsetMinutes ?? 120;
    if (restaurant) delete restaurant.timezoneOffsetMinutes;
    const now = new Date();
    const openNow = isOpenAt(hours, now, offset);
    return { ...payload, openNow, nextOpen: openNow ? null : nextOpening(hours, now, offset) };
  }
}
