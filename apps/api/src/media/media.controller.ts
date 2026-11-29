import {
  Controller, Inject, Post, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RestaurantRole } from '@prisma/client';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { CurrentMembership, MembershipInfo, RestaurantRoles } from '../common/decorators';
import { MAX_UPLOAD_BYTES, STORAGE_DRIVER, StorageDriver } from './storage.driver';
import { errors } from '../common/errors';

@Controller('restaurants/:restaurantId/uploads')
@UseGuards(RestaurantGuard)
export class MediaController {
  constructor(@Inject(STORAGE_DRIVER) private readonly storage: StorageDriver) {}

  @Post()
  @RestaurantRoles(RestaurantRole.MANAGER)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(@UploadedFile() file?: { buffer: Buffer; mimetype: string; originalname: string }) {
    if (!file) throw errors.badRequest('UPLOAD_MISSING', 'Attach a file field named "file"');
    const stored = await this.storage.store({
      buffer: file.buffer,
      mimeType: file.mimetype,
      originalName: file.originalname,
    });
    return { ...stored, driver: this.storage.name };
  }
}
