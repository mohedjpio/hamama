import { Injectable } from '@nestjs/common';
import { IsNotEmpty, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { errors } from '../common/errors';

export class CreateThemeDto {
  @IsString() @MinLength(1) @MaxLength(80)
  name!: string;

  @IsObject()
  settings!: Record<string, unknown>;
}

export class UpdateThemeDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  name?: string;

  @IsOptional() @IsObject()
  settings?: Record<string, unknown>;
}

export const PRESET_THEMES: Record<string, Record<string, unknown>> = {
  classic: {
    primaryColor: '#e2552f', backgroundColor: '#ffffff', textColor: '#1a1a1a',
    cardColor: '#f7f5f2', fontFamily: 'system-ui', borderRadius: '12px',
  },
  dark: {
    primaryColor: '#f2b134', backgroundColor: '#0b0f14', textColor: '#e7edf3',
    cardColor: '#131a22', fontFamily: 'system-ui', borderRadius: '12px',
  },
  cafe: {
    primaryColor: '#7a5c3e', backgroundColor: '#fbf7f0', textColor: '#2e241b',
    cardColor: '#f0e8dc', fontFamily: 'Georgia, serif', borderRadius: '16px',
  },
};

@Injectable()
export class ThemesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  private async invalidate(restaurantId: string): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { slug: true } });
    if (r) await this.cache.invalidate(PUBLIC_MENU_KEY(r.slug));
  }

  presets() {
    return PRESET_THEMES;
  }

  list(restaurantId: string) {
    return this.prisma.menuTheme.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(restaurantId: string, dto: CreateThemeDto) {
    const theme = await this.prisma.menuTheme.create({
      data: { restaurantId, name: dto.name, settings: dto.settings as Prisma.InputJsonValue },
    });
    await this.invalidate(restaurantId);
    return theme;
  }

  async update(restaurantId: string, themeId: string, dto: UpdateThemeDto) {
    const existing = await this.prisma.menuTheme.findFirst({
      where: { id: themeId, restaurantId },
    });
    if (!existing) throw errors.themeNotFound();
    const updated = await this.prisma.menuTheme.update({
      where: { id: themeId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.settings !== undefined
          ? { settings: { ...(existing.settings as object), ...dto.settings } as Prisma.InputJsonValue }
          : {}),
      },
    });
    await this.invalidate(restaurantId);
    return updated;
  }

  async remove(restaurantId: string, themeId: string) {
    // Detach from menus first so the FK does not block deletion.
    await this.prisma.menu.updateMany({
      where: { restaurantId, themeId },
      data: { themeId: null },
    });
    const deleted = await this.prisma.menuTheme.deleteMany({
      where: { id: themeId, restaurantId },
    });
    if (deleted.count === 0) throw errors.themeNotFound();
    await this.invalidate(restaurantId);
  }
}
