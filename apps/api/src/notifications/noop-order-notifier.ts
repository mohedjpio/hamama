import { Injectable, Logger } from '@nestjs/common';
import { OrderNotifier, OrderStatusNotification } from './order-notifier';

/** Default when Twilio is not configured: logs and does nothing. */
@Injectable()
export class NoopOrderNotifier implements OrderNotifier {
  private readonly logger = new Logger('OrderNotifier');
  readonly configured = false;

  async sendOrderStatus(_n: OrderStatusNotification): Promise<void> {
    this.logger.debug('Notifications not configured; skipping customer message');
  }
}
