import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../config';

export interface PaymobIntention {
  id: string;
  clientSecret: string;
  checkoutUrl: string;
}

/**
 * Paymob Unified Checkout (Intention API). The base URL is configurable so
 * tests run against a local mock Paymob server; production uses
 * https://accept.paymob.com. Keys come only from env.
 */
@Injectable()
export class PaymobService {
  private readonly logger = new Logger('Paymob');
  private readonly baseUrl = (process.env.PAYMOB_BASE_URL ?? 'https://accept.paymob.com').replace(/\/$/, '');

  constructor(@Inject('APP_CONFIG') private readonly config: AppConfig) {}

  get configured(): boolean {
    return Boolean(
      process.env.PAYMOB_API_KEY &&
      process.env.PAYMOB_PUBLIC_KEY &&
      process.env.PAYMOB_INTEGRATION_ID,
    );
  }

  async createIntention(input: {
    amountCents: number;
    currency: string;
    reference: string; // our invoice id, echoed back as special_reference
    itemName: string;
    buyerEmail: string;
    buyerName: string;
    /** Where Paymob sends the customer's browser after checkout. */
    returnUrl?: string;
  }): Promise<PaymobIntention> {
    const res = await fetch(`${this.baseUrl}/v1/intention/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Token ${process.env.PAYMOB_API_KEY}`,
      },
      body: JSON.stringify({
        amount: input.amountCents,
        currency: input.currency,
        payment_methods: [Number(process.env.PAYMOB_INTEGRATION_ID)],
        special_reference: input.reference,
        ...(input.returnUrl ? { redirection_url: input.returnUrl } : {}),
        items: [{
          name: input.itemName,
          amount: input.amountCents,
          quantity: 1,
          description: input.itemName,
        }],
        billing_data: {
          first_name: input.buyerName.split(' ')[0] ?? input.buyerName,
          last_name: input.buyerName.split(' ').slice(1).join(' ') || '-',
          email: input.buyerEmail,
          phone_number: 'NA',
          apartment: 'NA', floor: 'NA', street: 'NA',
          building: 'NA', city: 'NA', country: 'EG', state: 'NA',
          postal_code: 'NA', shipping_method: 'NA',
        },
      }),
    });
    if (!res.ok) {
      this.logger.error(`intention failed: HTTP ${res.status}`);
      throw new Error(`Paymob intention failed with HTTP ${res.status}`);
    }
    const body = (await res.json()) as { id: string; client_secret: string };
    const checkoutUrl =
      `${this.baseUrl}/unifiedcheckout/?publicKey=${process.env.PAYMOB_PUBLIC_KEY}&clientSecret=${body.client_secret}`;
    return { id: body.id, clientSecret: body.client_secret, checkoutUrl };
  }

  /**
   * Paymob webhook HMAC: HMAC-SHA512 over the concatenation of a fixed field
   * sequence of the transaction object, keyed by PAYMOB_HMAC_SECRET.
   */
  verifyWebhookHmac(obj: Record<string, unknown>, receivedHmac: unknown): boolean {
    const secret = process.env.PAYMOB_HMAC_SECRET;
    if (!secret || typeof receivedHmac !== 'string' || !receivedHmac) return false;
    const source = (obj.source_data ?? {}) as Record<string, unknown>;
    const fields: unknown[] = [
      obj.amount_cents, obj.created_at, obj.currency, obj.error_occured,
      obj.has_parent_transaction, obj.id, obj.integration_id, obj.is_3d_secure,
      obj.is_auth, obj.is_capture, obj.is_refunded, obj.is_standalone_payment,
      obj.is_voided, obj.order, obj.owner, obj.pending,
      source.pan, source.sub_type, source.type, obj.success,
    ];
    const concatenated = fields.map((f) => String(f ?? '')).join('');
    const computed = createHmac('sha512', secret).update(concatenated).digest('hex');
    const a = Buffer.from(computed, 'utf8');
    const b = Buffer.from(receivedHmac.toLowerCase(), 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
