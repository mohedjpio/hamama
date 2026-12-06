import {
  BadRequestException, Controller, Delete, Get, Inject, Post, Query, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma, RestaurantRole } from '@prisma/client';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { MAX_UPLOAD_BYTES, STORAGE_DRIVER, StorageDriver, extensionFor, sniffImageMime } from './storage.driver';
import { releaseAsset } from './assets.util';
import { errors } from '../common/errors';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';

const KINDS = new Set(['product', 'logo', 'other']);

@Controller('restaurants/:restaurantId/uploads')
@UseGuards(RestaurantGuard)
export class MediaController {
  constructor(
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly cache: CacheService,
  ) {}

  /** Storage usage vs the plan quota, for the builder's upload UI. */
  @Get('usage')
  @RestaurantRoles(RestaurantRole.MANAGER)
  async usage(@CurrentMembership() m: MembershipInfo) {
    const usedBytes = await this.subscriptions.storageUsageBytes(m.restaurantId);
    const quotaBytes = await this.subscriptions.storageQuotaBytes(m.restaurantId);
    return {
      usedBytes,
      quotaBytes,
      driver: this.storage.name,
    };
  }

  @Post()
  @RestaurantRoles(RestaurantRole.MANAGER)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(
    @CurrentMembership() m: MembershipInfo,
    @Query('kind') kind: string | undefined,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    if (!file) throw errors.badRequest('UPLOAD_MISSING', 'Attach a file field named "file"');
    // The multipart mimetype is the client's claim, and the drivers differ: the
    // local one sniffs for itself, the Cloudinary one only looked the claim up
    // in the allowlist. Sniff here, once, so every driver gets the real type and
    // the client's string never reaches storage.
    if (!extensionFor(file.mimetype)) {
      throw errors.badRequest('UPLOAD_TYPE_INVALID', 'Only JPEG, PNG and WebP images are accepted');
    }
    const mimeType = sniffImageMime(file.buffer);
    if (!mimeType) throw errors.badRequest('UPLOAD_CONTENT_INVALID', 'The file content is not a valid image');
    const assetKind = kind && KINDS.has(kind) ? kind : 'other';
    // Cheap refusal before touching the disk; the binding check is the one
    // under the restaurant lock below, so two uploads landing together cannot
    // both pass the quota.
    await this.subscriptions.assertStorageAvailable(m.restaurantId, file.buffer.length);
    const stored = await this.storage.store({
      buffer: file.buffer,
      mimeType,
      originalName: file.originalname,
    });
    try {
      await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        await this.subscriptions.assertStorageAvailableTx(tx, m.restaurantId, stored.bytes);
        await tx.mediaAsset.create({
          data: {
            restaurantId: m.restaurantId,
            kind: assetKind,
            url: stored.url,
            bytes: stored.bytes,
            mimeType: stored.mimeType,
          },
        });
      });
    } catch (e) {
      // The row is what the quota counts, so a refused upload must not leave a
      // file behind. Best-effort: some drivers cannot delete.
      await this.storage.remove?.(stored.url).catch(() => undefined);
      throw e;
    }
    const usedBytes = await this.subscriptions.storageUsageBytes(m.restaurantId);
    const quotaBytes = await this.subscriptions.storageQuotaBytes(m.restaurantId);
    return { ...stored, kind: assetKind, driver: this.storage.name, usedBytes, quotaBytes };
  }

  /**
   * Drop a stored asset (by its URL) and free its quota. Services call this
   * when an image stops being referenced (product image removed, logo
   * replaced); it is also exposed so the builder can delete outright.
   */
  @Delete()
  @RestaurantRoles(RestaurantRole.MANAGER)
  async remove(@CurrentMembership() m: MembershipInfo, @Query('url') url?: string) {
    if (!url) throw new BadRequestException({ code: 'UPLOAD_URL_MISSING', message: 'Pass ?url=' });
    // Unreference first: no product image or logo may keep pointing at a file
    // that is about to disappear, then drop the asset and bust the cached
    // public menu so the change is visible immediately.
    await this.prisma.client.productImage.deleteMany({ where: { restaurantId: m.restaurantId, url } });
    await this.prisma.client.restaurantSetting.updateMany({
      where: { restaurantId: m.restaurantId, logoUrl: url },
      data: { logoUrl: null },
    });
    await releaseAsset(this.prisma, this.storage, m.restaurantId, url);
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: m.restaurantId }, select: { slug: true },
    });
    if (restaurant) await this.cache.invalidate(PUBLIC_MENU_KEY(restaurant.slug));
    return { released: true };
  }
}
