import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { STORAGE_DRIVER, StorageDriver } from '../media/storage.driver';
import { releaseAsset } from '../media/assets.util';
import { errors } from '../common/errors';

/** Photos per product by plan code. Keeps free menus light and paid ones rich. */
const IMAGE_CAP_BY_PLAN: Record<string, number> = { starter: 3, pro: 10 };
const IMAGE_CAP_DEFAULT = 3;
import {
  AddProductImageDto,
  AttachModifierGroupDto,
  CreateProductDto,
  CreateVariantDto,
  ReorderDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './dto/menus.dto';

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly subscriptions: SubscriptionsService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  private async invalidate(restaurantId: string): Promise<void> {
    const r = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { slug: true } });
    if (r) await this.cache.invalidate(PUBLIC_MENU_KEY(r.slug));
  }

  private async assertCategory(restaurantId: string, categoryId: string) {
    const category = await this.prisma.client.category.findUnique({
      where: { id_restaurantId: { id: categoryId, restaurantId } },
    });
    if (!category) throw errors.categoryNotFound();
    return category;
  }

  private async assertProduct(restaurantId: string, productId: string) {
    const product = await this.prisma.client.product.findUnique({
      where: { id_restaurantId: { id: productId, restaurantId } },
    });
    if (!product) throw errors.productNotFound();
    return product;
  }

  async list(restaurantId: string, categoryId: string) {
    await this.assertCategory(restaurantId, categoryId);
    return this.prisma.client.product.findMany({
      where: { restaurantId, categoryId },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        variants: { orderBy: { sortOrder: 'asc' } },
        modifierGroups: { include: { group: { include: { options: true } } } },
      },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async create(restaurantId: string, categoryId: string, dto: CreateProductDto) {
    await this.assertCategory(restaurantId, categoryId);
    // The plan cap and the next sortOrder are both read-then-write: hold the
    // restaurant row so two creates landing together cannot both pass the cap.
    const product = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.subscriptions.assertWithinLimitTx(tx, restaurantId, 'products');
      const max = await tx.product.aggregate({
        where: { restaurantId, categoryId },
        _max: { sortOrder: true },
      });
      return tx.product.create({
        data: {
          restaurantId,
          categoryId,
          name: dto.name,
          nameEn: dto.nameEn,
          nameFr: dto.nameFr,
          description: dto.description,
          descriptionEn: dto.descriptionEn,
          descriptionFr: dto.descriptionFr,
          basePrice: dto.basePrice,
          sortOrder: (max._max.sortOrder ?? -1) + 1,
        },
      });
    });
    await this.invalidate(restaurantId);
    return product;
  }

  async update(restaurantId: string, productId: string, dto: UpdateProductDto) {
    await this.assertProduct(restaurantId, productId);
    if (dto.categoryId !== undefined) {
      await this.assertCategory(restaurantId, dto.categoryId); // same-tenant move only
    }
    const updated = await this.prisma.client.product.update({
      where: { id_restaurantId: { id: productId, restaurantId } },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.descriptionEn !== undefined ? { descriptionEn: dto.descriptionEn } : {}),
        ...(dto.descriptionFr !== undefined ? { descriptionFr: dto.descriptionFr } : {}),
        ...(dto.basePrice !== undefined ? { basePrice: dto.basePrice } : {}),
        ...(dto.isAvailable !== undefined ? { isAvailable: dto.isAvailable } : {}),
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
      },
    });
    await this.invalidate(restaurantId);
    return updated;
  }

  async remove(restaurantId: string, productId: string) {
    await this.prisma.client.product.delete({
      where: { id_restaurantId: { id: productId, restaurantId } },
    }).catch(() => { throw errors.productNotFound(); });
    await this.invalidate(restaurantId);
  }

  async reorder(restaurantId: string, categoryId: string, dto: ReorderDto) {
    await this.assertCategory(restaurantId, categoryId);
    const count = await this.prisma.client.product.count({
      where: { restaurantId, categoryId, id: { in: dto.orderedIds } },
    });
    if (count !== dto.orderedIds.length) {
      throw errors.badRequest('REORDER_IDS_INVALID', 'Every id must be a product of this category');
    }
    await this.prisma.$transaction(
      dto.orderedIds.map((id, index) =>
        this.prisma.client.product.update({
          where: { id_restaurantId: { id, restaurantId } },
          data: { sortOrder: index },
        }),
      ),
    );
    await this.invalidate(restaurantId);
    return this.list(restaurantId, categoryId);
  }

  // ---- Images ----

  async addImage(restaurantId: string, productId: string, dto: AddProductImageDto) {
    await this.assertProduct(restaurantId, productId);
    const effective = await this.subscriptions.effectivePlan(restaurantId);
    const cap = effective
      ? (IMAGE_CAP_BY_PLAN[effective.plan.code] ?? IMAGE_CAP_DEFAULT)
      : IMAGE_CAP_DEFAULT;
    const count = await this.prisma.client.productImage.count({ where: { restaurantId, productId } });
    if (count >= cap) {
      throw errors.forbiddenSubscription(
        'PRODUCT_IMAGE_LIMIT',
        `Your plan allows at most ${cap} photos per product. Remove one or upgrade.`,
      );
    }
    const max = await this.prisma.client.productImage.aggregate({
      where: { restaurantId, productId },
      _max: { sortOrder: true },
    });
    const image = await this.prisma.client.productImage.create({
      data: {
        restaurantId,
        productId,
        url: dto.url,
        altText: dto.altText,
        sortOrder: dto.sortOrder ?? (max._max.sortOrder ?? -1) + 1,
      },
    });
    await this.invalidate(restaurantId);
    return image;
  }

  async removeImage(restaurantId: string, imageId: string) {
    const image = await this.prisma.client.productImage.findFirst({
      where: { id: imageId, restaurantId },
    });
    if (!image) throw errors.productNotFound();
    await this.prisma.client.productImage.delete({ where: { id: image.id } });
    // Free the plan quota (best effort; no-op for URLs we did not store).
    await releaseAsset(this.prisma, this.storage, restaurantId, image.url);
    await this.invalidate(restaurantId);
  }

  // ---- Variants ----

  async addVariant(restaurantId: string, productId: string, dto: CreateVariantDto) {
    await this.assertProduct(restaurantId, productId);
    const max = await this.prisma.client.productVariant.aggregate({
      where: { restaurantId, productId },
      _max: { sortOrder: true },
    });
    const variant = await this.prisma.client.productVariant.create({
      data: {
        restaurantId,
        productId,
        name: dto.name,
        nameEn: dto.nameEn,
        nameFr: dto.nameFr,
        price: dto.price,
        sortOrder: (max._max.sortOrder ?? -1) + 1,
      },
    });
    await this.invalidate(restaurantId);
    return variant;
  }

  async updateVariant(restaurantId: string, variantId: string, dto: UpdateVariantDto) {
    const existing = await this.prisma.client.productVariant.findFirst({
      where: { id: variantId, restaurantId },
    });
    if (!existing) throw errors.variantNotFound();
    const updated = await this.prisma.client.productVariant.update({
      where: { id: variantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.price !== undefined ? { price: dto.price } : {}),
        ...(dto.isAvailable !== undefined ? { isAvailable: dto.isAvailable } : {}),
      },
    });
    await this.invalidate(restaurantId);
    return updated;
  }

  async removeVariant(restaurantId: string, variantId: string) {
    const deleted = await this.prisma.client.productVariant.deleteMany({
      where: { id: variantId, restaurantId },
    });
    if (deleted.count === 0) throw errors.variantNotFound();
    await this.invalidate(restaurantId);
  }

  // ---- Modifier group attachment ----

  async attachModifierGroup(restaurantId: string, productId: string, dto: AttachModifierGroupDto) {
    await this.assertProduct(restaurantId, productId);
    const group = await this.prisma.client.modifierGroup.findUnique({
      where: { id_restaurantId: { id: dto.groupId, restaurantId } },
    });
    if (!group) throw errors.modifierGroupNotFound();
    const link = await this.prisma.client.productModifierGroup.upsert({
      where: { productId_modifierGroupId: { productId, modifierGroupId: dto.groupId } },
      create: { productId, modifierGroupId: dto.groupId, restaurantId },
      update: {},
    });
    await this.invalidate(restaurantId);
    return link;
  }

  async detachModifierGroup(restaurantId: string, productId: string, groupId: string) {
    const deleted = await this.prisma.client.productModifierGroup.deleteMany({
      where: { productId, modifierGroupId: groupId, restaurantId },
    });
    if (deleted.count === 0) throw errors.modifierGroupNotFound();
    await this.invalidate(restaurantId);
  }
}
