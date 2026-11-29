import { Module } from '@nestjs/common';
import { QrController } from './qr.controller';
import { RestaurantGuard } from '../common/guards/restaurant.guard';

@Module({
  controllers: [QrController],
  providers: [RestaurantGuard],
})
export class QrModule {}
