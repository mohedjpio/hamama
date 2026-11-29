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
    amount_cents: 19900, created_at: '2026-11-29T00:00:00.000000', currency: 'EGP',
    error_occured: false, has_parent_transaction: false, id: 900001,
    integration_id: 12345, is_3d_secure: true, is_auth: false, is_capture: false,
    is_refunded: false, is_standalone_payment: true, is_voided: false,
    order: 777, owner: 555, pending: false,
    source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' },
    success: true, special_reference: '', ...over,
  };
}

describe('Billing: plans, subscriptions, Paymob webhook (e2e, real DB + mock Paymob)', () => {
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
    process.env.PAYMOB_BASE_URL = `http://127.0.0.1:${(paymob.address() as AddressInfo).port}`;
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
    await new Promise<void>((r) => paymob.close(() => r()));
    delete process.env.PAYMOB_BASE_URL;
  });
  beforeEach(async () => { await cleanAll(t); });

  async function ownerWithRestaurant() {
    const owner = await registerAndLogin(t.http, 'owner@bill.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Billing Bistro');
    return { owner, rest, auth: `Bearer ${owner.accessToken}` };
  }

  async function postWebhook(obj: Record<string, unknown>, valid = true) {
    const hmac = valid
      ? paymobHmac(obj, 'test-paymob-hmac-secret')
      : 'deadbeef';
    return t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${hmac}`).send({ obj });
  }

  it('public plans endpoint lists seeded plans', async () => {
    const res = await t.http.get('/api/v1/plans').expect(200);
    expect(res.body.map((p: { code: string }) => p.code)).toEqual(['starter', 'pro']);
  });

  it('restaurant creation starts a 14-day TRIAL on starter', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200);
    expect(res.body.status).toBe('TRIAL');
    expect(res.body.plan.code).toBe('starter');
    const days = (new Date(res.body.trialEndsAt).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(13);
    expect(days).toBeLessThan(15);
  });

  it('checkout prices from the DB plan, hits Paymob intention, returns checkout URL', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });

    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth)
      .send({ planId: plan.id, interval: 'ANNUAL' }).expect(201);

    expect(res.body.checkoutUrl).toContain('/unifiedcheckout/');
    expect(res.body.checkoutUrl).toContain('clientSecret=cs_1');
    expect(res.body.invoice.amount).toBe('4990'); // DB annual price, client never sent it
    expect(intentions).toHaveLength(1);
    expect(intentions[0].amount).toBe(499000);
    expect(intentions[0].currency).toBe('EGP');
    expect(intentions[0].special_reference).toBe(res.body.invoice.id);

    const sub = await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200);
    expect(sub.body.status).toBe('TRIAL'); // NOT activated by checkout
  });

  it('webhook happy path: subscription ACTIVE, invoice PAID, transaction PAID', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    const checkout = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth).send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;

    const obj = webhookObj({ special_reference: checkout.invoice.id });
    const res = await postWebhook(obj);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('paid');

    const sub = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;
    expect(sub.status).toBe('ACTIVE');
    const days = (new Date(sub.currentPeriodEnd).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(28);
    expect(days).toBeLessThan(31);

    const invoices = (await t.http.get(`/api/v1/restaurants/${rest.id}/invoices`)
      .set('Authorization', auth).expect(200)).body;
    expect(invoices[0].status).toBe('PAID');
    expect(invoices[0].transactions[0].status).toBe('PAID');
  });

  it('rejects invalid HMAC and records the event', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    const checkout = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth).send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;

    const res = await postWebhook(webhookObj({ special_reference: checkout.invoice.id }), false);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('WEBHOOK_HMAC_INVALID');

    const sub = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;
    expect(sub.status).toBe('TRIAL'); // untouched

    const event = await t.prisma.paymentWebhookEvent.findFirst();
    expect(event?.hmacValid).toBe(false);
  });

  it('rejects amount/currency mismatch even with a valid HMAC', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    const checkout = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth).send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;

    const obj = webhookObj({ special_reference: checkout.invoice.id, amount_cents: 100 });
    const res = await postWebhook(obj);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('WEBHOOK_AMOUNT_MISMATCH');

    const sub = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;
    expect(sub.status).toBe('TRIAL');
  });

  it('duplicate webhook is idempotent: second identical event changes nothing', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    const checkout = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth).send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;

    const obj = webhookObj({ special_reference: checkout.invoice.id });
    await postWebhook(obj);
    const first = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;

    const dup = await postWebhook(obj);
    expect(dup.body.status).toBe('duplicate');

    const second = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;
    expect(second.currentPeriodEnd).toEqual(first.currentPeriodEnd);
    const invoices = await t.prisma.invoice.findMany({ where: { restaurantId: rest.id } });
    expect(invoices.filter((i) => i.status === 'PAID')).toHaveLength(1);
  });

  it('failed payment marks transaction/invoice FAILED, subscription PAST_DUE if it was ACTIVE', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });

    const c1 = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', auth).send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;
    await postWebhook(webhookObj({ id: 900010, special_reference: c1.invoice.id }));

    const c2 = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/renew`)
      .set('Authorization', auth).expect(201)).body;
    const failObj = webhookObj({ id: 900011, success: false, special_reference: c2.invoice.id });
    const res = await postWebhook(failObj);
    expect(res.body.status).toBe('failed');

    const sub = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`)
      .set('Authorization', auth).expect(200)).body;
    expect(sub.status).toBe('PAST_DUE');
    const invoice = await t.prisma.invoice.findUniqueOrThrow({ where: { id: c2.invoice.id } });
    expect(invoice.status).toBe('FAILED');
  });

  it('cancel sets CANCELLED; double cancel rejected', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/cancel`)
      .set('Authorization', auth).expect(201);
    expect(res.body.status).toBe('CANCELLED');
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/cancel`)
      .set('Authorization', auth).expect(400);
  });

  it('only OWNER can checkout or cancel', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const staff = await registerAndLogin(t.http, 'staff@bill.com');
    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', auth).send({ email: 'staff@bill.com', role: 'MANAGER' }).expect(201);
    const plan = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ planId: plan.id, interval: 'MONTHLY' }).expect(403);
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/cancel`)
      .set('Authorization', `Bearer ${staff.accessToken}`).expect(403);
  });

  it('subscription limits are enforced for products, menus, team members', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const starter = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    await t.prisma.plan.update({
      where: { id: starter.id },
      data: { maxProducts: 1, maxMenus: 1, maxTeamMembers: 1 },
    });

    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'M1' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'C1' }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth).send({ name: 'P1', basePrice: 10 }).expect(201);

    const p2 = await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth).send({ name: 'P2', basePrice: 10 }).expect(403);
    expect(p2.body.code).toBe('SUBSCRIPTION_LIMIT');

    const m2 = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'M2' }).expect(403);
    expect(m2.body.code).toBe('SUBSCRIPTION_LIMIT');

    await registerAndLogin(t.http, 'extra@bill.com');
    const member = await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', auth).send({ email: 'extra@bill.com', role: 'STAFF' }).expect(403);
    expect(member.body.code).toBe('SUBSCRIPTION_LIMIT');

    // upgrade the plan -> limits lift
    await t.prisma.plan.update({
      where: { id: starter.id },
      data: { maxProducts: null, maxMenus: null, maxTeamMembers: null },
    });
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'M2' }).expect(201);
  });

  it('expired subscription blocks builder writes until renewed', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    // force the trial into the past and sweep
    await t.prisma.subscription.updateMany({
      where: { restaurantId: rest.id },
      data: { trialEndsAt: new Date(Date.now() - 1000) },
    });
    const { SubscriptionsService } = await import('../../src/billing/subscriptions.service');
    const sweeper = new SubscriptionsService(t.prisma as never, t.prisma as never);
    const result = await sweeper.sweep();
    expect(result.expired).toBeGreaterThan(0);

    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'Blocked' }).expect(403);
    expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
  });
});
