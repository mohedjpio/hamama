import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { errors } from '../common/errors';
import { CreateCategoryDto, ReorderDto, UpdateCategoryDto } from './dto/menus.dto';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  private async invalidate(restaurantId: string): Promise<void> {
    const r = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { slug: true } });
    if (r) await this.cache.invalidate(PUBLIC_MENU_KEY(r.slug));
  }

  private async assertMenu(restaurantId: string, menuId: string) {
    const menu = await this.prisma.client.menu.findUnique({
      where: { id_restaurantId: { id: menuId, restaurantId } },
    });
    if (!menu) throw errors.menuNotFound();
    return menu;
  }

  async list(restaurantId: string, menuId: string) {
    await this.assertMenu(restaurantId, menuId);
    return this.prisma.client.category.findMany({
      where: { restaurantId, menuId },
      include: { _count: { select: { products: true } } },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async create(restaurantId: string, menuId: string, dto: CreateCategoryDto) {
    await this.assertMenu(restaurantId, menuId);
    const max = await this.prisma.client.category.aggregate({
      where: { restaurantId, menuId },
      _max: { sortOrder: true },
    });
    const category = await this.prisma.client.category.create({
      data: {
        restaurantId,
        menuId,
        name: dto.name,
        nameEn: dto.nameEn,
        nameFr: dto.nameFr,
        sortOrder: (max._max.sortOrder ?? -1) + 1,
      },
    });
    await this.invalidate(restaurantId);
    return category;
  }

  async update(restaurantId: string, categoryId: string, dto: UpdateCategoryDto) {
    const updated = await this.prisma.client.category.update({
      where: { id_restaurantId: { id: categoryId, restaurantId } },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    }).catch(() => { throw errors.categoryNotFound(); });
    await this.invalidate(restaurantId);
    return updated;
  }

  async remove(restaurantId: string, categoryId: string) {
    await this.prisma.client.category.delete({
      where: { id_restaurantId: { id: categoryId, restaurantId } },
    }).catch(() => { throw errors.categoryNotFound(); });
    await this.invalidate(restaurantId);
  }

  /** Reorder categories inside one menu; every id must belong to it. */
  async reorder(restaurantId: string, menuId: string, dto: ReorderDto) {
    await this.assertMenu(restaurantId, menuId);
    const count = await this.prisma.client.category.count({
      where: { restaurantId, menuId, id: { in: dto.orderedIds } },
    });
    if (count !== dto.orderedIds.length) {
      throw errors.badRequest('REORDER_IDS_INVALID', 'Every id must be a category of this menu');
    }
    await this.prisma.$transaction(
      dto.orderedIds.map((id, index) =>
        this.prisma.client.category.update({
          where: { id_restaurantId: { id, restaurantId } },
          data: { sortOrder: index },
        }),
      ),
    );
    await this.invalidate(restaurantId);
    return this.list(restaurantId, menuId);
  }
}
