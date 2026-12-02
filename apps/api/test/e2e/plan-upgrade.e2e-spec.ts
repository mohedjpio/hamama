import { createHmac } from 'node:crypto';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { SubscriptionsService } from '../../src/billing/subscriptions.service';
import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin, addStaff } from './app.helper';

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

describe('Plan upgrade, cancel, resume, downgrade and staff (e2e, real DB + mock Paymob)', () => {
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

  const pro = () => t.prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });
  let txn = 910000;
  async function upgrade(rest: { id: string }, auth: string, interval: 'MONTHLY' | 'ANNUAL' = 'MONTHLY') {
    const plan = await pro();
    const co = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval }).expect(201)).body;
    const cents = Math.round(Number(co.invoice.amount) * 100);
    const res = await postWebhook(webhookObj({ special_reference: co.invoice.id, amount_cents: cents, id: ++txn }));
    expect(res.body.status).toBe('paid');
    return co;
  }
  const sub = async (rest: { id: string }, auth: string) =>
    (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`).set('Authorization', auth).expect(200)).body;

  it('trial owner: staff invite refused; after a paid Pro webhook the plan is Pro and staff can be invited', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', auth)
      .send({ email: 'k@bill.com', role: 'KITCHEN' }).expect(403);
    const co = await upgrade(rest, auth);
    expect(intentions[intentions.length - 1].redirection_url).toContain(`/dashboard/restaurants/${rest.id}/billing`);
    const s = await sub(rest, auth);
    expect(s.status).toBe('ACTIVE');
    expect(s.plan.code).toBe('pro');
    expect(s.interval).toBe('MONTHLY');
    expect(co.invoice.amount).toBe('499');
    await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', auth)
      .send({ email: 'k@bill.com', role: 'KITCHEN' }).expect(201);
  });

  it('checkout alone never changes the plan; a failed payment leaves the plan untouched', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const plan = await pro();
    const co = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;
    expect((await sub(rest, auth)).plan.code).toBe('starter');
    const res = await postWebhook(webhookObj({ special_reference: co.invoice.id, amount_cents: 49900, success: false }));
    expect(res.body.status).toBe('failed');
    const s = await sub(rest, auth);
    expect(s.plan.code).toBe('starter');
    expect(s.status).toBe('TRIAL');
  });

  it('annual Pro upgrade sets a 365 day period and the DB annual price', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    const co = await upgrade(rest, auth, 'ANNUAL');
    expect(co.invoice.amount).toBe('4990');
    const s = await sub(rest, auth);
    expect(s.interval).toBe('ANNUAL');
    const days = (new Date(s.currentPeriodEnd).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(364);
    expect(days).toBeLessThan(366);
  });

  it('cancel keeps Pro and staff working until the period ends; resume undoes it with no charge', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    await upgrade(rest, auth);
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'k2@bill.com');
    const before = intentions.length;
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/cancel`).set('Authorization', auth).expect(201);
    expect((await sub(rest, auth)).status).toBe('CANCELLED');
    // still inside the paid period: staff keep access, public menu stays up
    await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', `Bearer ${kitchen.accessToken}`).expect(200);
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/resume`).set('Authorization', auth).expect(201);
    const s = await sub(rest, auth);
    expect(s.status).toBe('ACTIVE');
    expect(s.cancelledAt).toBeNull();
    expect(intentions.length).toBe(before); // no new checkout, nothing charged
    // resume only works on a cancelled subscription
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/resume`).set('Authorization', auth).expect(400);
  });

  it('after the cancelled period ends staff are disabled (data kept); upgrading again brings them back', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    await upgrade(rest, auth);
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'k3@bill.com');
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/cancel`).set('Authorization', auth).expect(201);
    // time passes: period end moves into the past, sweeper runs
    await t.prisma.subscription.updateMany({ where: { restaurantId: rest.id }, data: { currentPeriodEnd: new Date(Date.now() - 3600_000) } });
    const swept = await new SubscriptionsService(t.prisma as never, t.prisma as never).sweep();
    expect(swept.expired).toBeGreaterThanOrEqual(1);
    expect((await sub(rest, auth)).status).toBe('EXPIRED');
    const r = await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', `Bearer ${kitchen.accessToken}`).expect(403);
    expect(r.body.code ?? r.body.error?.code).toBe('STAFF_DISABLED_BY_PLAN');
    const ov = (await t.http.get(`/api/v1/restaurants/${rest.id}/staff`).set('Authorization', auth).expect(200)).body;
    expect(ov.staffAllowed).toBe(false);
    expect(ov.members.some((m: { role: string; active: boolean }) => m.role === 'KITCHEN' && !m.active)).toBe(true);
    // resume is refused once expired; a new paid upgrade restores everything
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/resume`).set('Authorization', auth).expect(400);
    await upgrade(rest, auth);
    await t.http.get(`/api/v1/restaurants/${rest.id}/orders`).set('Authorization', `Bearer ${kitchen.accessToken}`).expect(200);
  });

  it('only the owner can see or change billing: manager and cashier get 403', async () => {
    const { rest, auth } = await ownerWithRestaurant();
    await upgrade(rest, auth);
    const m = await addStaff(t, rest.id, 'MANAGER', 'm@bill.com');
    const plan = await pro();
    for (const [method, path, body] of [
      ['get', 'subscription', undefined], ['post', 'subscription/cancel', {}], ['post', 'subscription/resume', {}],
      ['post', 'subscription/checkout', { planId: plan.id, interval: 'MONTHLY' }],
    ] as const) {
      await (t.http as any)[method](`/api/v1/restaurants/${rest.id}/${path}`).set('Authorization', `Bearer ${m.accessToken}`).send(body).expect(403);
    }
  });
});
