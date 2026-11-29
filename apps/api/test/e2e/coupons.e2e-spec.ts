import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import {
  TestApp, cleanAll, createRestaurant, createTestApp, makePlatformAdmin, makeRestrictedAdmin, registerAndLogin,
} from './app.helper';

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
    amount_cents: 19900, created_at: '2026-11-29T00:00:00.000000', currency: 'EGP',
    error_occured: false, has_parent_transaction: false, id: 900001,
    integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false,
    is_refunded: false, is_standalone_payment: true, is_voided: false,
    order: 777, owner: 555, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success: true, special_reference: '', ...over,
  };
}

describe('Coupons: admin management + checkout discounts (e2e, mock Paymob)', () => {
  let t: TestApp;
  let paymob: Server;
  let intentions: Array<Record<string, unknown>>;

  beforeAll(async () => {
    intentions = [];
    paymob = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (req.url === '/v1/intention/' && req.method === 'POST') {
          intentions.push(JSON.parse(body));
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: `int_${intentions.length}`, client_secret: `cs_${intentions.length}` }));
          return;
        }
        res.writeHead(404).end();
      });
    });
    await new Promise<void>((r) => paymob.listen(0, '127.0.0.1', r));
    process.env.PAYMOB_BASE_URL = `http://127.0.0.1:${(paymob.address() as AddressInfo).port}`;
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
    await new Promise<void>((r) => paymob.close(() => r()));
    delete process.env.PAYMOB_BASE_URL;
  });
  beforeEach(async () => { await cleanAll(t); intentions.length = 0; });

  async function adminToken() {
    const admin = await registerAndLogin(t.http, 'root@platform.com', 'Root');
    await makePlatformAdmin(t.prisma, admin.userId);
    return `Bearer ${admin.accessToken}`;
  }

  async function ownerSetup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Coupon Cafe');
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    return { owner, rest, plan, auth: `Bearer ${owner.accessToken}` };
  }

  it('admin coupon CRUD with permissions + audit', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'NODISCOUNT' }).expect(400);
    const created = await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'RAMADAN25', percentOff: 25, maxRedemptions: 100 }).expect(201);
    expect(created.body.code).toBe('RAMADAN25');

    const list = await t.http.get('/api/v1/admin/coupons').set('Authorization', admin).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]._count.redemptions).toBe(0);

    // restricted admin without coupons.manage is rejected
    const limited = await registerAndLogin(t.http, 'limited@platform.com', 'Limited');
    await makeRestrictedAdmin(t.prisma, limited.userId, ['restaurants.read']);
    await t.http.post('/api/v1/admin/coupons').set('Authorization', `Bearer ${limited.accessToken}`)
      .send({ code: 'NOPE', percentOff: 10 }).expect(403);
    // but can use restaurants.read
    await t.http.get('/api/v1/admin/restaurants').set('Authorization', `Bearer ${limited.accessToken}`).expect(200);
    // and not restaurants.suspend
    const { rest } = await ownerSetup();
    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`).set('Authorization', `Bearer ${limited.accessToken}`)
      .send({}).expect(403);

    const deactivated = await t.http.post(`/api/v1/admin/coupons/${created.body.id}/deactivate`)
      .set('Authorization', admin).expect(201);
    expect(deactivated.body.isActive).toBe(false);

    const audit = await t.http.get('/api/v1/admin/audit-log').set('Authorization', admin).expect(200);
    expect(audit.body.map((a: { action: string }) => a.action)).toEqual(['coupons.deactivate', 'coupons.create']);
  });

  it('percentOff coupon discounts checkout and the webhook pays the discounted amount', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'RAMADAN25', percentOff: 25 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();

    const checkout = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'RAMADAN25' }).expect(201)).body;
    expect(checkout.invoice.amount).toBe('149.25'); // 199 * 0.75
    expect(intentions[0].amount).toBe(14925); // Paymob charges the discounted amount

    const obj = webhookObj({ special_reference: checkout.invoice.id, amount_cents: 14925 });
    const hmac = paymobHmac(obj, 'test-paymob-hmac-secret');
    const res = await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj });
    expect(res.status).toBe(200);
    const sub = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;
    expect(sub.status).toBe('ACTIVE');
  });

  it('amountOff floors at zero; invalid, reused and deactivated coupons are rejected', async () => {
    const admin = await adminToken();
    const big = await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'FREE', amountOff: 9999 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();

    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'DOES-NOT-EXIST' }).expect(400);

    const free = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'FREE' }).expect(201)).body;
    expect(free.invoice.amount).toBe('0');

    // same restaurant cannot redeem the same coupon twice
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'FREE' }).expect(400);

    // deactivated coupon rejected
    await t.http.post(`/api/v1/admin/coupons/${big.body.id}/deactivate`).set('Authorization', admin).expect(201);
    const other = await registerAndLogin(t.http, 'other@shop.com');
    const rest2 = await createRestaurant(t.http, other.accessToken, 'Other Cafe');
    await t.http.post(`/api/v1/restaurants/${rest2.id}/subscription/checkout`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'FREE' }).expect(400);
  });
});
