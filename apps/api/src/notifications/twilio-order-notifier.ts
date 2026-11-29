import { Injectable, Logger } from '@nestjs/common';
import { OrderNotifier, OrderStatusNotification } from './order-notifier';

const STATUS_AR: Record<string, string> = {
  CONFIRMED: 'تم تأكيد طلبك',
  PREPARING: 'طلبك قيد التحضير',
  READY: 'طلبك جاهز',
  OUT_FOR_DELIVERY: 'طلبك في الطريق إليك',
  COMPLETED: 'تم تسليم طلبك',
  CANCELLED: 'تم إلغاء طلبك',
};

/**
 * Twilio implementation. WhatsApp is used when TWILIO_WHATSAPP_FROM is set
 * (e.g. whatsapp:+15551234567, or the sandbox number), otherwise SMS from
 * TWILIO_SMS_FROM. Egyptian numbers without a country code get +20.
 */
@Injectable()
export class TwilioOrderNotifier implements OrderNotifier {
  private readonly logger = new Logger('TwilioOrderNotifier');
  readonly configured = true;

  // Overridable for tests and regional proxies; production uses api.twilio.com.
  private readonly baseUrl = (process.env.TWILIO_BASE_URL ?? 'https://api.twilio.com').replace(/\/$/, '');
  private readonly sid = process.env.TWILIO_ACCOUNT_SID ?? '';
  private readonly token = process.env.TWILIO_AUTH_TOKEN ?? '';
  private readonly whatsappFrom = process.env.TWILIO_WHATSAPP_FROM ?? '';
  private readonly smsFrom = process.env.TWILIO_SMS_FROM ?? '';

  private e164(phone: string): string {
    const digits = phone.replace(/[^0-9]/g, '');
    // Egyptian local mobile: 01xxxxxxxxx -> +201xxxxxxxxx
    if (digits.startsWith('01') && digits.length === 11) return `+2${digits}`;
    if (digits.startsWith('20')) return `+${digits}`;
    return `+${digits}`;
  }

  private buildMessage(n: OrderStatusNotification): string {
    const statusLine = STATUS_AR[n.status] ?? `Order status: ${n.status}`;
    return `${n.restaurantName}\n${statusLine} (#${n.orderNumber})`;
  }

  async sendOrderStatus(n: OrderStatusNotification): Promise<void> {
    const to = this.e164(n.customerPhone);
    const useWhatsApp = Boolean(this.whatsappFrom);
    const from = useWhatsApp ? this.whatsappFrom : this.smsFrom;
    const params = new URLSearchParams({
      To: useWhatsApp ? `whatsapp:${to}` : to,
      From: from,
      Body: this.buildMessage(n),
    });

    const res = await fetch(
      `${this.baseUrl}/2010-04-01/Accounts/${this.sid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${Buffer.from(`${this.sid}:${this.token}`).toString('base64')}`,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Twilio send failed (${res.status}): ${text.slice(0, 200)}`);
    }
    this.logger.log(`Order #${n.orderNumber} status ${n.status} sent via ${useWhatsApp ? 'WhatsApp' : 'SMS'}`);
  }
}
