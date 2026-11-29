import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { errors } from '../common/errors';
import {
  CreateModifierGroupDto,
  CreateModifierOptionDto,
  UpdateModifierGroupDto,
  UpdateModifierOptionDto,
} from './dto/menus.dto';

@Injectable()
export class ModifiersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  private async invalidate(restaurantId: string): Promise<void> {
    const r = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { slug: true } });
    if (r) await this.cache.invalidate(PUBLIC_MENU_KEY(r.slug));
  }

  listGroups(restaurantId: string) {
    return this.prisma.client.modifierGroup.findMany({
      where: { restaurantId },
      include: { options: true },
      orderBy: { name: 'asc' },
    });
  }

  async createGroup(restaurantId: string, dto: CreateModifierGroupDto) {
    if (dto.minSelections > dto.maxSelections) {
      throw errors.badRequest('MODIFIER_RANGE_INVALID', 'minSelections cannot exceed maxSelections');
    }
    const group = await this.prisma.client.modifierGroup.create({
      data: {
        restaurantId,
        name: dto.name,
        nameEn: dto.nameEn,
        nameFr: dto.nameFr,
        minSelections: dto.minSelections,
        maxSelections: dto.maxSelections,
      },
      include: { options: true },
    });
    await this.invalidate(restaurantId);
    return group;
  }

  async updateGroup(restaurantId: string, groupId: string, dto: UpdateModifierGroupDto) {
    const existing = await this.prisma.client.modifierGroup.findUnique({
      where: { id_restaurantId: { id: groupId, restaurantId } },
    });
    if (!existing) throw errors.modifierGroupNotFound();
    const min = dto.minSelections ?? existing.minSelections;
    const max = dto.maxSelections ?? existing.maxSelections;
    if (min > max) {
      throw errors.badRequest('MODIFIER_RANGE_INVALID', 'minSelections cannot exceed maxSelections');
    }
    const updated = await this.prisma.client.modifierGroup.update({
      where: { id_restaurantId: { id: groupId, restaurantId } },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.minSelections !== undefined ? { minSelections: dto.minSelections } : {}),
        ...(dto.maxSelections !== undefined ? { maxSelections: dto.maxSelections } : {}),
      },
      include: { options: true },
    });
    await this.invalidate(restaurantId);
    return updated;
  }

  async removeGroup(restaurantId: string, groupId: string) {
    await this.prisma.client.modifierGroup.delete({
      where: { id_restaurantId: { id: groupId, restaurantId } },
    }).catch(() => { throw errors.modifierGroupNotFound(); });
    await this.invalidate(restaurantId);
  }

  async addOption(restaurantId: string, groupId: string, dto: CreateModifierOptionDto) {
    const group = await this.prisma.client.modifierGroup.findUnique({
      where: { id_restaurantId: { id: groupId, restaurantId } },
    });
    if (!group) throw errors.modifierGroupNotFound();
    const option = await this.prisma.client.modifierOption.create({
      data: {
        restaurantId,
        groupId,
        name: dto.name,
        nameEn: dto.nameEn,
        nameFr: dto.nameFr,
        priceAdjustment: dto.priceAdjustment ?? 0,
      },
    });
    await this.invalidate(restaurantId);
    return option;
  }

  async updateOption(restaurantId: string, optionId: string, dto: UpdateModifierOptionDto) {
    const existing = await this.prisma.client.modifierOption.findFirst({
      where: { id: optionId, restaurantId },
    });
    if (!existing) throw errors.modifierOptionNotFound();
    const updated = await this.prisma.client.modifierOption.update({
      where: { id: optionId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.nameEn !== undefined ? { nameEn: dto.nameEn } : {}),
        ...(dto.nameFr !== undefined ? { nameFr: dto.nameFr } : {}),
        ...(dto.priceAdjustment !== undefined ? { priceAdjustment: dto.priceAdjustment } : {}),
        ...(dto.isAvailable !== undefined ? { isAvailable: dto.isAvailable } : {}),
      },
    });
    await this.invalidate(restaurantId);
    return updated;
  }

  async removeOption(restaurantId: string, optionId: string) {
    const deleted = await this.prisma.client.modifierOption.deleteMany({
      where: { id: optionId, restaurantId },
    });
    if (deleted.count === 0) throw errors.modifierOptionNotFound();
    await this.invalidate(restaurantId);
  }
}
