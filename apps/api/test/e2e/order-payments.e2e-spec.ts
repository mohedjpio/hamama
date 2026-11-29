import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/** Mirrors PaymobService.verifyWebhookHmac's field order. */
function paymobHmac(obj: Record<string, unknown>, secret: string): string {
  const source = (obj.source_data ?? {}) as Record<string, unknown>;
  const fields: unknown[] = [
    obj.amount_cents, obj.created_at, obj.currency, obj.error_occured,
    obj.has_parent_transaction, obj.id, obj.integration_id, obj.is_3d_secure,
    obj.is_auth, obj.is_capture, obj.is_refunded, obj.is_standalone_payment,
    obj.is_voided, obj.order, obj.owner, obj.pending,
    source.pan, source.sub_type, source.type, obj.success,
  ];
  return createHmac('sha512', secret).update(fields.map((f) => String(f ?? '')).join('')).digest('hex');
}

function webhookObj(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    amount_cents: 5000, created_at: '2026-11-29T00:00:00.000000', currency: 'EGP',
    error_occured: false, has_parent_transaction: false, id: 910001,
    integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false,
    is_refunded: false, is_standalone_payment: true, is_voided: false,
    order: 777, owner: 555, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success: true, special_reference: '', ...over,
  };
}

describe('Order online payments via Paymob (e2e, real DB + mock Paymob)', () => {
  let t: TestApp;
  let paymob: Server;
  let intentions: Array<Record<string, unknown>>;
  let paymobBaseUrl: string;

  beforeAll(async () => {
    intentions = [];
    paymob = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (req.url === '/v1/intention/' && req.method === 'POST') {
          const parsed = JSON.parse(body);
          intentions.push(parsed);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: `int_${intentions.length}`, client_secret: `cs_${intentions.length}` }));
          return;
        }
        res.writeHead(404).end();
      });
    });
    await new Promise<void>((r) => paymob.listen(0, '127.0.0.1', r));
    paymobBaseUrl = `http://127.0.0.1:${(paymob.address() as AddressInfo).port}`;
    process.env.PAYMOB_BASE_URL = paymobBaseUrl;
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
    await new Promise<void>((r) => paymob.close(() => r()));
    delete process.env.PAYMOB_BASE_URL;
  });
  beforeEach(async () => { await cleanAll(t); intentions.length = 0; });

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@pay.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Pay Bistro');
    const menu = await t.prisma.menu.create({
      data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' },
    });
    const cat = await t.prisma.category.create({
      data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' },
    });
    const fries = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Fries', basePrice: 50 },
    });
    return { rest, fries };
  }

  const orderBody = (phone: string) => ({
    type: 'PICKUP',
    customerName: 'Ahmed Hassan',
    customerPhone: phone,
    paymentMethod: 'ONLINE',
    items: [{ productId: '', quantity: 1 }],
  });

  async function placeOnline(rest: { slug: string }, fries: { id: string }, phone: string) {
    const body = orderBody(phone);
    body.items[0].productId = fries.id;
    const res = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send(body).expect(201);
    const stored = await t.prisma.order.findUnique({ where: { id: res.body.id ?? undefined } })
      ?? await t.prisma.order.findFirst({ where: { orderNumber: res.body.orderNumber } });
    return { res, stored: stored! };
  }

  it('ONLINE order returns a Paymob checkout URL and parks payment as PENDING', async () => {
    const { rest, fries } = await setup();
    const { res, stored } = await placeOnline(rest, fries, '01011112222');

    expect(res.body.paymentMethod).toBe('ONLINE');
    expect(res.body.paymentStatus).toBe('PENDING');
    expect(res.body.paymentUrl).toContain(`${paymobBaseUrl}/unifiedcheckout/`);
    expect(res.body.paymentUrl).toContain('publicKey=test-paymob-public-key');
    expect(res.body.paymentUrl).toContain('clientSecret=cs_1');

    // Intention carried the server-computed total, not client input: 50 EGP.
    expect(intentions).toHaveLength(1);
    expect(intentions[0].amount).toBe(5000);
    expect(intentions[0].currency).toBe('EGP');
    expect(String(intentions[0].special_reference)).toBe(`order:${stored.id}`);

    expect(stored.paymentMethod).toBe('ONLINE');
    expect(stored.paymentStatus).toBe('PENDING');
    expect(stored.paymentIntentionId).toBe('int_1');
  });

  it('CASH order keeps the old shape: no paymentUrl, UNPAID', async () => {
    const { rest, fries } = await setup();
    const res = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: 'Cash Customer', customerPhone: '01033334444',
      items: [{ productId: fries.id, quantity: 1 }],
    }).expect(201);
    expect(res.body.paymentMethod).toBe('CASH');
    expect(res.body.paymentStatus).toBe('UNPAID');
    expect(res.body.paymentUrl).toBeNull();
    expect(intentions).toHaveLength(0);
  });

  it('valid success webhook marks the order PAID and records the transaction', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01055556666');

    const obj = webhookObj({ special_reference: `order:${stored.id}` });
    const hmac = paymobHmac(obj, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj }).expect(200);

    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: stored.id } });
    expect(after.paymentStatus).toBe('PAID');
    expect(after.paidAt).not.toBeNull();

    const tx = await t.prisma.paymentTransaction.findMany({ where: { restaurantId: rest.id } });
    expect(tx).toHaveLength(1);
    expect(tx[0].status).toBe('PAID');
    expect(String(tx[0].amount)).toBe('50');
    expect(tx[0].invoiceId).toBeNull();
  });

  it('duplicate webhook delivery is idempotent', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01077778888');

    const obj = webhookObj({ special_reference: `order:${stored.id}` });
    const hmac = paymobHmac(obj, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj }).expect(200);
    const dup = await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj }).expect(200);
    expect(dup.body.status).toBe('duplicate');

    const tx = await t.prisma.paymentTransaction.findMany({ where: { restaurantId: rest.id } });
    expect(tx).toHaveLength(1); // still exactly one
  });

  it('invalid HMAC never marks the order paid', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01099990000');

    const obj = webhookObj({ special_reference: `order:${stored.id}` });
    await t.http.post('/api/v1/billing/webhooks/paymob?hmac=deadbeef').send({ obj }).expect(400);

    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: stored.id } });
    expect(after.paymentStatus).toBe('PENDING');
    expect(after.paidAt).toBeNull();
  });

  it('amount mismatch is rejected and the order stays PENDING', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01012121212');

    const obj = webhookObj({ special_reference: `order:${stored.id}`, amount_cents: 100 });
    const hmac = paymobHmac(obj, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj }).expect(400);

    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: stored.id } });
    expect(after.paymentStatus).toBe('PENDING');
  });

  it('failed payment webhook marks the order FAILED', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01034343434');

    const obj = webhookObj({ special_reference: `order:${stored.id}`, success: false });
    const hmac = paymobHmac(obj, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj }).expect(200);

    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: stored.id } });
    expect(after.paymentStatus).toBe('FAILED');
    expect(after.paidAt).toBeNull();
  });

  it('public menu payload exposes onlinePayment availability', async () => {
    const { rest } = await setup();
    const res = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(res.body.restaurant.onlinePayment).toBe(true); // PAYMOB_* set in test env
  });

  it('retry-payment on a FAILED order issues a fresh intention', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01045454545');

    const fail = webhookObj({ special_reference: `order:${stored.id}`, success: false });
    const hmac = paymobHmac(fail, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj: fail }).expect(200);

    const res = await t.http
      .post(`/api/v1/public/menus/${rest.slug}/orders/${stored.orderNumber}/retry-payment`)
      .send({ customerPhone: '01045454545' })
      .expect(201);
    expect(res.body.paymentUrl).toContain('clientSecret=cs_2');
    expect(res.body.paymentStatus).toBe('PENDING');

    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: stored.id } });
    expect(after.paymentStatus).toBe('PENDING');
    expect(after.paymentIntentionId).toBe('int_2');
    expect(intentions[1].special_reference).toBe(`order:${stored.id}`);
    expect(intentions[1].redirection_url).toContain(`/m/${rest.slug}/order`);
  });

  it('retry-payment is refused for PAID, CASH and wrong-phone orders', async () => {
    const { rest, fries } = await setup();
    const { stored } = await placeOnline(rest, fries, '01056565656');

    // wrong phone: same not-found as a bad order number (no oracle)
    await t.http
      .post(`/api/v1/public/menus/${rest.slug}/orders/${stored.orderNumber}/retry-payment`)
      .send({ customerPhone: '01000000001' })
      .expect(404);

    // paid order
    const ok = webhookObj({ special_reference: `order:${stored.id}` });
    const hmac = paymobHmac(ok, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj: ok }).expect(200);
    const paidRetry = await t.http
      .post(`/api/v1/public/menus/${rest.slug}/orders/${stored.orderNumber}/retry-payment`)
      .send({ customerPhone: '01056565656' })
      .expect(400);
    expect(paidRetry.body.code).toBe('PAYMENT_ALREADY_PAID');

    // cash order
    const cash = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: 'Cash One', customerPhone: '01067676767',
      items: [{ productId: fries.id, quantity: 1 }],
    }).expect(201);
    const cashRetry = await t.http
      .post(`/api/v1/public/menus/${rest.slug}/orders/${cash.body.orderNumber}/retry-payment`)
      .send({ customerPhone: '01067676767' })
      .expect(400);
    expect(cashRetry.body.code).toBe('PAYMENT_NOT_ONLINE');
  });

  it('unknown order reference is rejected', async () => {
    await setup();
    const obj = webhookObj({ special_reference: 'order:00000000-0000-4000-8000-000000000000' });
    const hmac = paymobHmac(obj, 'test-paymob-hmac-secret');
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj }).expect(400);
  });
});
