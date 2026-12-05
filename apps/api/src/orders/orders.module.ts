import { Module } from '@nestjs/common';
import { CourierSelfController, CouriersController, OrderEditPasswordController, OrdersController, PublicOrderChatController, PublicOrdersController, PublicTableOrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { OrderCouriersService } from './order-couriers.service';
import { OrderEditsService } from './order-edits.service';
import { OrderReadService } from './orders-read.service';
import { MenuPricingService } from './menu-pricing.service';
import { PublicOrdersService } from './public-orders.service';
import { PublicOrderTrackingService } from './public-order-tracking.service';
import { OrderEventsService } from './order-events.service';
import { OrderChatService } from './order-chat.service';
import { CourierReportService } from './courier-report.service';
import { PrismaModule } from '../prisma/prisma.module';
import { RateLimitModule } from '../common/rate-limit/rate-limit.module';
import { MediaModule } from '../media/media.module';
import { PrintingModule } from '../printing/printing.module';

@Module({
  imports: [PrismaModule, RateLimitModule, MediaModule, PrintingModule],
  controllers: [OrdersController, CouriersController, CourierSelfController, OrderEditPasswordController, PublicOrderChatController, PublicOrdersController, PublicTableOrdersController],
  providers: [OrdersService, OrderReadService, OrderCouriersService, OrderEditsService, MenuPricingService, PublicOrdersService, PublicOrderTrackingService, OrderEventsService, OrderChatService, CourierReportService],
})
export class OrdersModule {}
