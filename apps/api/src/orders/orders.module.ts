import { Module } from '@nestjs/common';
import { OrdersController, PublicOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { PublicOrdersService } from './public-orders.service';
import { PrismaModule } from '../prisma/prisma.module';
import { RateLimitModule } from '../common/rate-limit/rate-limit.module';

@Module({
  imports: [PrismaModule, RateLimitModule],
  controllers: [OrdersController, PublicOrdersController],
  providers: [OrdersService, PublicOrdersService],
})
export class OrdersModule {}
