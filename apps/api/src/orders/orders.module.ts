import { Module } from '@nestjs/common';
import { CourierSelfController, CouriersController, OrdersController, PublicOrderChatController, PublicOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { PublicOrdersService } from './public-orders.service';
import { OrderEventsService } from './order-events.service';
import { OrderChatService } from './order-chat.service';
import { CourierReportService } from './courier-report.service';
import { PrismaModule } from '../prisma/prisma.module';
import { RateLimitModule } from '../common/rate-limit/rate-limit.module';
import { MediaModule } from '../media/media.module';

@Module({
  imports: [PrismaModule, RateLimitModule, MediaModule],
  controllers: [OrdersController, CouriersController, CourierSelfController, PublicOrderChatController, PublicOrdersController],
  providers: [OrdersService, PublicOrdersService, OrderEventsService, OrderChatService, CourierReportService],
})
export class OrdersModule {}
