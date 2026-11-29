import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { TwilioOrderNotifier } from '../../src/notifications/twilio-order-notifier';
import { NoopOrderNotifier } from '../../src/notifications/noop-order-notifier';

describe('TwilioOrderNotifier (mock Twilio API)', () => {
  let twilio: Server;
  let requests: Array<{ auth: string | undefined; body: URLSearchParams }>;

  beforeAll(async () => {
    requests = [];
    twilio = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        requests.push({ auth: req.headers.authorization, body: new URLSearchParams(body) });
        res.writeHead(201, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ sid: 'SM123' }));
      });
    });
    await new Promise<void>((r) => twilio.listen(0, '127.0.0.1', r));
    process.env.TWILIO_BASE_URL = `http://127.0.0.1:${(twilio.address() as AddressInfo).port}`;
    process.env.TWILIO_ACCOUNT_SID = 'AC_test';
    process.env.TWILIO_AUTH_TOKEN = 'token_test';
  });
  afterAll(async () => {
    await new Promise<void>((r) => twilio.close(() => r()));
    delete process.env.TWILIO_BASE_URL;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_WHATSAPP_FROM;
    delete process.env.TWILIO_SMS_FROM;
  });
  beforeEach(() => {
    requests.length = 0;
    delete process.env.TWILIO_WHATSAPP_FROM;
    delete process.env.TWILIO_SMS_FROM;
  });

  const notification = {
    customerPhone: '01011112222',
    orderNumber: 7,
    status: 'READY',
    restaurantName: 'مطعم النيل',
  };

  it('sends SMS with E.164 normalization and basic auth', async () => {
    process.env.TWILIO_SMS_FROM = '+1555000111';
    const n = new TwilioOrderNotifier();
    expect(n.configured).toBe(true);

    await n.sendOrderStatus(notification);

    expect(requests).toHaveLength(1);
    const { auth, body } = requests[0];
    expect(auth).toBe(`Basic ${Buffer.from('AC_test:token_test').toString('base64')}`);
    expect(body.get('To')).toBe('+201011112222'); // Egyptian local -> +20
    expect(body.get('From')).toBe('+1555000111');
    const text = body.get('Body')!;
    expect(text).toContain('مطعم النيل');
    expect(text).toContain('طلبك جاهز');
    expect(text).toContain('#7');
  });

  it('prefers WhatsApp addressing when TWILIO_WHATSAPP_FROM is set', async () => {
    process.env.TWILIO_WHATSAPP_FROM = 'whatsapp:+1555000222';
    const n = new TwilioOrderNotifier();

    await n.sendOrderStatus(notification);

    expect(requests[0].body.get('To')).toBe('whatsapp:+201011112222');
    expect(requests[0].body.get('From')).toBe('whatsapp:+1555000222');
  });

  it('keeps already-international numbers as-is', async () => {
    process.env.TWILIO_SMS_FROM = '+1555000111';
    const n = new TwilioOrderNotifier();
    await n.sendOrderStatus({ ...notification, customerPhone: '+971501234567' });
    expect(requests[0].body.get('To')).toBe('+971501234567');
  });

  it('unknown status falls back to an English status line', async () => {
    process.env.TWILIO_SMS_FROM = '+1555000111';
    const n = new TwilioOrderNotifier();
    await n.sendOrderStatus({ ...notification, status: 'SOMETHING_NEW' });
    expect(requests[0].body.get('Body')).toContain('Order status: SOMETHING_NEW');
  });
});

describe('NoopOrderNotifier', () => {
  it('is not configured and silently accepts sends', async () => {
    const n = new NoopOrderNotifier();
    expect(n.configured).toBe(false);
    await expect(
      n.sendOrderStatus({ customerPhone: '01000000000', orderNumber: 1, status: 'READY', restaurantName: 'X' }),
    ).resolves.toBeUndefined();
  });
});
