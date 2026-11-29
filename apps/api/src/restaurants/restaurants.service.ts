import { Injectable } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { errors } from '../common/errors';
import { deriveSlug, isReservedSlug, isValidSlug } from './slug.util';
import { CreateRestaurantDto, UpdateRestaurantDto } from './dto/restaurant.dto';

@Injectable()
export class RestaurantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async create(ownerId: string, dto: CreateRestaurantDto) {
    const slug = dto.slug ?? deriveSlug(dto.name);
    if (!isValidSlug(slug) || isReservedSlug(slug)) throw errors.slugInvalid();

    const taken = await this.prisma.restaurant.findUnique({ where: { slug } });
    if (taken) throw errors.slugTaken();

    const restaurant = await this.prisma.restaurant.create({
      data: {
        name: dto.name,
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

  async update(restaurantId: string, dto: UpdateRestaurantDto) {
    await this.getById(restaurantId);
    return this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
        ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
      },
    });
  }
}
