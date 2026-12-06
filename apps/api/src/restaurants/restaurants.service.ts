import { Inject, Injectable } from '@nestjs/common';
import { Prisma, RestaurantRole } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { STORAGE_DRIVER, StorageDriver } from '../media/storage.driver';
import { releaseAsset } from '../media/assets.util';
import { errors } from '../common/errors';
import { suggestTimezone } from '../common/geo';
import { deriveSlug, isReservedSlug, isValidSlug } from './slug.util';
import { CreateRestaurantDto, UpdateRestaurantDto, UpdateSettingsDto } from './dto/restaurant.dto';
import { CreateDeliveryZoneDto, UpdateDeliveryZoneDto } from './dto/delivery-zones.dto';

@Injectable()
export class RestaurantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly cache: CacheService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  async create(ownerId: string, dto: CreateRestaurantDto) {
    const slug = dto.slug ?? deriveSlug(dto.name);
    if (!isValidSlug(slug) || isReservedSlug(slug)) throw errors.slugInvalid();

    // RLS hides all restaurants without a tenant context, so the slug check
    // must use the bypass client to actually see existing rows.
    const taken = await this.adminDb.restaurant.findUnique({ where: { slug } });
    if (taken) throw errors.slugTaken();

    // RLS: restaurant creation runs on the bypass client (no tenant context
    // exists yet); membership/settings/trial rows are tenant-scoped writes,
    // so they run inside the new restaurant's tenant context.
    const restaurant = await this.adminDb.restaurant.create({
      data: {
        name: dto.name,
        nameEn: dto.nameEn,
        nameFr: dto.nameFr,
        description: dto.description,
        descriptionEn: dto.descriptionEn,
        descriptionFr: dto.descriptionFr,
        cuisine: dto.cuisine?.trim() || null,
        area: dto.area?.trim() || null,
        slug,
        currency: dto.currency ?? 'EGP',
        locale: dto.locale ?? 'ar',
        timezoneOffsetMinutes: dto.timezoneOffsetMinutes ?? 120,
        createdById: ownerId,
      },
    });
    await this.prisma.withTenant(restaurant.id, async () => {
      await this.prisma.client.restaurantMember.create({
        data: { restaurantId: restaurant.id, userId: ownerId, role: RestaurantRole.OWNER },
      });
      await this.prisma.client.restaurantSetting.create({ data: { restaurantId: restaurant.id } });
      await this.subscriptions.startTrial(restaurant.id);
    });
    return restaurant;
  }

  async listMine(userId: string) {
    const memberships = await this.adminDb.restaurantMember.findMany({
      where: { userId },
      include: { restaurant: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({ role: m.role, restaurant: m.restaurant }));
  }

  async getById(restaurantId: string) {
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId },
      include: { settings: true },
    });
    if (!restaurant) throw errors.restaurantNotFound();
    return restaurant;
  }

  async updateSettings(restaurantId: string, dto: UpdateSettingsDto) {
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId },
      include: { settings: true },
    });
    if (!restaurant) throw errors.restaurantNotFound();
    // A logo has to be a file this restaurant owns, in whatever form the driver
    // returned it: a local /uploads path or an absolute Cloudinary URL. The
    // ownership check is the same either way, because an absolute URL used to be
    // accepted on trust - which let one tenant point its menu at another
    // tenant's file, or at any outside host.
    if (dto.logoUrl !== undefined && dto.logoUrl !== null && dto.logoUrl !== '') {
      const own = await this.prisma.client.mediaAsset.findFirst({
        where: { restaurantId, url: dto.logoUrl },
        select: { id: true },
      });
      if (!own) throw errors.logoNotOwned();
    }
    const previousLogo = restaurant.settings?.logoUrl ?? null;
    const settings = await this.prisma.client.restaurantSetting.upsert({
      where: { restaurantId },
      create: {
        restaurantId,
        phone: dto.phone,
        address: dto.address,
        logoUrl: dto.logoUrl,
        ...(dto.openingHours !== undefined
          ? { openingHours: dto.openingHours === null ? Prisma.DbNull : (dto.openingHours as Prisma.InputJsonValue) }
          : {}),
        ...(dto.autoPrint !== undefined ? { autoPrint: dto.autoPrint } : {}),
      },
      update: {
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
        ...(dto.prepMinutes !== undefined ? { prepMinutes: dto.prepMinutes } : {}),
        ...(dto.openingHours !== undefined
          ? { openingHours: dto.openingHours === null ? Prisma.DbNull : (dto.openingHours as Prisma.InputJsonValue) }
          : {}),
        ...(dto.autoPrint !== undefined ? { autoPrint: dto.autoPrint } : {}),
      },
    });
    // A replaced/removed logo frees its quota and its stored file.
    if (dto.logoUrl !== undefined && previousLogo && previousLogo !== dto.logoUrl) {
      await releaseAsset(this.prisma, this.storage, restaurantId, previousLogo);
    }
    await this.cache.invalidate(PUBLIC_MENU_KEY(restaurant.slug));
    return settings;
  }

  /** The orders-board auto-print toggle. Cashier and up; delivery prints ignore it. */
  async setAutoPrint(restaurantId: string, autoPrint: boolean) {
    await this.getById(restaurantId);
    await this.prisma.client.restaurantSetting.upsert({
      where: { restaurantId },
      create: { restaurantId, autoPrint },
      update: { autoPrint },
    });
    return { autoPrint };
  }

  /**
   * The offset a dropped pin suggests. A suggestion only: the screen prefills
   * the owner's picker with it, and whatever the owner saves is what the
   * restaurant runs on. Offline: tz-lookup is bundled, no key, no call out.
   */
  async suggestTimezone(latitude: number, longitude: number) {
    return suggestTimezone(latitude, longitude);
  }

  async update(restaurantId: string, dto: UpdateRestaurantDto, role: RestaurantRole) {
    // The currency is the owner's to set. A manager runs the floor, not the
    // shop's money: every report, receipt and screen reads this value, so it is
    // one step above the profile fields that live on this same route.
    if (dto.currency !== undefined && role !== RestaurantRole.OWNER) throw errors.forbiddenRole();
    const existing = await this.getById(restaurantId);

    // A currency change is allowed at any time and applies from that moment. What
    // keeps history honest is not a lock here: every order stores its own
    // currency, every shift snapshots the one it opened under, and the reports
    // read those rather than this field. Nothing is converted.
    const updated = await this.prisma.client.restaurant.update({
      where: { id: restaurantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.descriptionEn !== undefined ? { descriptionEn: dto.descriptionEn } : {}),
        ...(dto.descriptionFr !== undefined ? { descriptionFr: dto.descriptionFr } : {}),
        // Blank clears the chip; the directory prints nothing for an empty value.
        ...(dto.cuisine !== undefined ? { cuisine: dto.cuisine.trim() || null } : {}),
        ...(dto.area !== undefined ? { area: dto.area.trim() || null } : {}),
        ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
        ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
        ...(dto.timezoneOffsetMinutes !== undefined ? { timezoneOffsetMinutes: dto.timezoneOffsetMinutes } : {}),
        ...(dto.courierDelayMinutes !== undefined ? { courierDelayMinutes: dto.courierDelayMinutes } : {}),
        ...(dto.latitude !== undefined ? { latitude: dto.latitude } : {}),
        ...(dto.longitude !== undefined ? { longitude: dto.longitude } : {}),
        ...(dto.timezoneSource !== undefined ? { timezoneSource: dto.timezoneSource } : {}),
      },
    });
    await this.cache.invalidate(PUBLIC_MENU_KEY(existing.slug));
    return updated;
  }

  /* ---------- Delivery zones ---------- */

  listDeliveryZones(restaurantId: string) {
    return this.prisma.client.deliveryZone.findMany({
      where: { restaurantId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async createDeliveryZone(restaurantId: string, dto: CreateDeliveryZoneDto) {
    const restaurant = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId } });
    if (!restaurant) throw errors.restaurantNotFound();
    const zone = await this.prisma.client.deliveryZone.create({
      data: {
        restaurantId,
        name: dto.name,
        fee: dto.fee,
        minOrder: dto.minOrder ?? 0,
        etaMinutes: dto.etaMinutes,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
    await this.cache.invalidate(PUBLIC_MENU_KEY(restaurant.slug));
    return zone;
  }

  async updateDeliveryZone(restaurantId: string, zoneId: string, dto: UpdateDeliveryZoneDto) {
    const zone = await this.prisma.client.deliveryZone.findFirst({
      where: { id: zoneId, restaurantId },
      include: { restaurant: true },
    });
    if (!zone) throw errors.deliveryZoneNotFound();
    const updated = await this.prisma.client.deliveryZone.update({
      where: { id: zoneId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.fee !== undefined ? { fee: dto.fee } : {}),
        ...(dto.minOrder !== undefined ? { minOrder: dto.minOrder } : {}),
        ...(dto.etaMinutes !== undefined ? { etaMinutes: dto.etaMinutes } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    await this.cache.invalidate(PUBLIC_MENU_KEY(zone.restaurant.slug));
    return updated;
  }

  async deleteDeliveryZone(restaurantId: string, zoneId: string) {
    const zone = await this.prisma.client.deliveryZone.findFirst({
      where: { id: zoneId, restaurantId },
      include: { restaurant: true },
    });
    if (!zone) throw errors.deliveryZoneNotFound();
    await this.prisma.client.deliveryZone.delete({ where: { id: zoneId } });
    await this.cache.invalidate(PUBLIC_MENU_KEY(zone.restaurant.slug));
  }
}
