import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { errors } from '../common/errors';
import { CreateMenuDto, UpdateMenuDto, SetDesignSettingDto } from './dto/menus.dto';

/**
 * Menus for one restaurant. Every query is scoped by restaurantId taken from
 * the caller's membership (set by RestaurantGuard), never from the body.
 * Publishing is exclusive per restaurant (D-012): publishing a menu
 * unpublishes every other menu of that restaurant, so the public menu is
 * unambiguous. Every mutation invalidates that restaurant's public cache.
 */
@Injectable()
export class MenusService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  private async invalidate(restaurantId: string): Promise<void> {
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId },
      select: { slug: true },
    });
    if (restaurant) await this.cache.invalidate(PUBLIC_MENU_KEY(restaurant.slug));
  }

  list(restaurantId: string) {
    return this.prisma.client.menu.findMany({
      where: { restaurantId },
      include: { _count: { select: { categories: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async get(restaurantId: string, menuId: string) {
    const menu = await this.prisma.client.menu.findUnique({
      where: { id_restaurantId: { id: menuId, restaurantId } },
      include: {
        theme: true,
        designSettings: true,
        categories: {
          orderBy: { sortOrder: 'asc' },
          include: {
            products: {
              orderBy: { sortOrder: 'asc' },
              include: {
                images: { orderBy: { sortOrder: 'asc' } },
                variants: { orderBy: { sortOrder: 'asc' } },
                modifierGroups: { include: { group: { include: { options: true } } } },
              },
            },
          },
        },
      },
    });
    if (!menu) throw errors.menuNotFound();
    return menu;
  }

  async create(restaurantId: string, dto: CreateMenuDto) {
    // Count and insert under the restaurant row lock: two menus created at the
    // same moment cannot both pass the plan cap.
    const menu = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.subscriptions.assertWithinLimitTx(tx, restaurantId, 'menus');
      return tx.menu.create({
        data: { restaurantId, name: dto.name, nameEn: dto.nameEn, nameFr: dto.nameFr },
      });
    });
    await this.invalidate(restaurantId);
    return menu;
  }

  async update(restaurantId: string, menuId: string, dto: UpdateMenuDto) {
    const menu = await this.prisma.client.menu.findUnique({
      where: { id_restaurantId: { id: menuId, restaurantId } },
    });
    if (!menu) throw errors.menuNotFound();

    if (dto.themeId !== undefined && dto.themeId !== null) {
      // R-6: the composite FK now refuses a cross-tenant theme at the database,
      // so this check is what turns that into a clear themeNotFound instead of a
      // 500, and it keeps the read honest under RLS.
      const theme = await this.prisma.client.menuTheme.findUnique({ where: { id: dto.themeId } });
      if (!theme || theme.restaurantId !== restaurantId) throw errors.themeNotFound();
    }

    const updated = await this.prisma.client.menu.update({
      where: { id_restaurantId: { id: menuId, restaurantId } },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.themeId !== undefined ? { themeId: dto.themeId } : {}),
      },
    });
    await this.invalidate(restaurantId);
    return updated;
  }

  async remove(restaurantId: string, menuId: string) {
    await this.get(restaurantId, menuId);
    await this.prisma.client.menu.delete({ where: { id_restaurantId: { id: menuId, restaurantId } } });
    await this.invalidate(restaurantId);
  }

  async publish(restaurantId: string, menuId: string) {
    const menu = await this.prisma.client.menu.findUnique({
      where: { id_restaurantId: { id: menuId, restaurantId } },
      include: { categories: { include: { products: true } } },
    });
    if (!menu) throw errors.menuNotFound();
    if (menu.categories.length === 0) {
      throw errors.badRequest('MENU_EMPTY', 'Cannot publish a menu with no categories');
    }

    const [published] = await this.prisma.$transaction([
      this.prisma.client.menu.update({
        where: { id_restaurantId: { id: menuId, restaurantId } },
        data: { status: 'PUBLISHED', publishedAt: new Date() },
      }),
      this.prisma.client.menu.updateMany({
        where: { restaurantId, id: { not: menuId }, status: 'PUBLISHED' },
        data: { status: 'UNPUBLISHED' },
      }),
    ]);
    await this.invalidate(restaurantId);
    return published;
  }

  async unpublish(restaurantId: string, menuId: string) {
    const updated = await this.prisma.client.menu.update({
      where: { id_restaurantId: { id: menuId, restaurantId } },
      data: { status: 'UNPUBLISHED' },
    }).catch(() => { throw errors.menuNotFound(); });
    await this.invalidate(restaurantId);
    return updated;
  }

  async setDesignSetting(restaurantId: string, menuId: string, dto: SetDesignSettingDto) {
    await this.get(restaurantId, menuId);
    const setting = await this.prisma.client.menuDesignSetting.upsert({
      where: { menuId_key: { menuId, key: dto.key } },
      create: { restaurantId, menuId, key: dto.key, value: dto.value as Prisma.InputJsonValue },
      update: { value: dto.value as Prisma.InputJsonValue },
    });
    await this.invalidate(restaurantId);
    return setting;
  }

  async deleteDesignSetting(restaurantId: string, menuId: string, key: string) {
    await this.get(restaurantId, menuId);
    await this.prisma.client.menuDesignSetting.deleteMany({ where: { menuId, restaurantId, key } });
    await this.invalidate(restaurantId);
  }
}
