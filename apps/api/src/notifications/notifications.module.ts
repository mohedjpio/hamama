import { Global, Module } from '@nestjs/common';
import { OrderNotifier } from './order-notifier';
import { NoopOrderNotifier } from './noop-order-notifier';
import { TwilioOrderNotifier } from './twilio-order-notifier';

export const ORDER_NOTIFIER = 'ORDER_NOTIFIER';

/** Twilio is active only with a full credential set; otherwise a noop. */
function twilioConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    (process.env.TWILIO_WHATSAPP_FROM || process.env.TWILIO_SMS_FROM),
  );
}

@Global()
@Module({
  providers: [
    {
      provide: ORDER_NOTIFIER,
      useFactory: (): OrderNotifier =>
        twilioConfigured() ? new TwilioOrderNotifier() : new NoopOrderNotifier(),
    },
  ],
  exports: [ORDER_NOTIFIER],
})
export class NotificationsModule {}
