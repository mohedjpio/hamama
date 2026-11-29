import { Module } from '@nestjs/common';
import { MediaController } from './media.controller';
import { RestaurantGuard } from '../common/guards/restaurant.guard';
import { STORAGE_DRIVER, StorageDriver } from './storage.driver';
import { LocalStorageDriver } from './local-storage.driver';
import { CloudinaryDriver } from './cloudinary.driver';

function buildDriver(): StorageDriver {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
    return new CloudinaryDriver(CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET);
  }
  return new LocalStorageDriver(process.env.UPLOAD_DIR ?? './uploads');
}

@Module({
  controllers: [MediaController],
  providers: [RestaurantGuard, { provide: STORAGE_DRIVER, useFactory: buildDriver }],
  exports: [STORAGE_DRIVER],
})
export class MediaModule {}
