import { Global, Module, OnModuleInit } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { SubscriptionsService } from './subscriptions.service';
import { PaymobService } from './paymob.service';
import { RestaurantGuard } from '../common/guards/restaurant.guard';

@Global()
@Module({
  controllers: [BillingController],
  providers: [BillingService, SubscriptionsService, PaymobService, RestaurantGuard],
  exports: [SubscriptionsService, PaymobService],
})
export class BillingModule implements OnModuleInit {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV !== 'test') {
      const timer = setInterval(() => { void this.subscriptions.sweep(); }, 60 * 60 * 1000);
      timer.unref();
    }
  }
}
