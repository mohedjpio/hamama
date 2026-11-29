import { Inject, Injectable } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { STORAGE_DRIVER, StorageDriver } from '../media/storage.driver';
import { releaseAsset } from '../media/assets.util';
import { errors } from '../common/errors';
import { deriveSlug, isReservedSlug, isValidSlug } from './slug.util';
import { CreateRestaurantDto, UpdateRestaurantDto, UpdateSettingsDto } from './dto/restaurant.dto';

@Injectable()
export class RestaurantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly cache: CacheService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  async create(ownerId: string, dto: CreateRestaurantDto) {
    const slug = dto.slug ?? deriveSlug(dto.name);
    if (!isValidSlug(slug) || isReservedSlug(slug)) throw errors.slugInvalid();

    const taken = await this.prisma.restaurant.findUnique({ where: { slug } });
    if (taken) throw errors.slugTaken();

    const restaurant = await this.prisma.restaurant.create({
      data: {
        name: dto.name,
        nameEn: dto.nameEn,
        nameFr: dto.nameFr,
        description: dto.description,
        descriptionEn: dto.descriptionEn,
        descriptionFr: dto.descriptionFr,
        slug,
        currency: dto.currency ?? 'EGP',
        locale: dto.locale ?? 'ar',
        createdById: ownerId,
        members: { create: { userId: ownerId, role: RestaurantRole.OWNER } },
        settings: { create: {} },
      },
    });
    await this.subscriptions.startTrial(restaurant.id);
    return restaurant;
  }

  async listMine(userId: string) {
    const memberships = await this.prisma.restaurantMember.findMany({
      where: { userId },
      include: { restaurant: true },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({ role: m.role, restaurant: m.restaurant }));
  }

  async getById(restaurantId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { settings: true },
    });
    if (!restaurant) throw errors.restaurantNotFound();
    return restaurant;
  }

  async updateSettings(restaurantId: string, dto: UpdateSettingsDto) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      include: { settings: true },
    });
    if (!restaurant) throw errors.restaurantNotFound();
    const previousLogo = restaurant.settings?.logoUrl ?? null;
    const settings = await this.prisma.restaurantSetting.upsert({
      where: { restaurantId },
      create: {
        restaurantId,
        phone: dto.phone,
        address: dto.address,
        logoUrl: dto.logoUrl,
      },
      update: {
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.address !== undefined ? { address: dto.address } : {}),
        ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
      },
    });
    // A replaced/removed logo frees its quota and its stored file.
    if (dto.logoUrl !== undefined && previousLogo && previousLogo !== dto.logoUrl) {
      await releaseAsset(this.prisma, this.storage, restaurantId, previousLogo);
    }
    await this.cache.invalidate(PUBLIC_MENU_KEY(restaurant.slug));
    return settings;
  }

  async update(restaurantId: string, dto: UpdateRestaurantDto) {
    const existing = await this.getById(restaurantId);
    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.descriptionEn !== undefined ? { descriptionEn: dto.descriptionEn } : {}),
        ...(dto.descriptionFr !== undefined ? { descriptionFr: dto.descriptionFr } : {}),
        ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
        ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
      },
    });
    await this.cache.invalidate(PUBLIC_MENU_KEY(existing.slug));
    return updated;
  }
}
