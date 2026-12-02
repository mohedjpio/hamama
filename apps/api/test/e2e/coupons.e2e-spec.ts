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
  let failIntentions = false;

  beforeAll(async () => {
    intentions = [];
    paymob = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (req.url === '/v1/intention/' && req.method === 'POST' && failIntentions) { res.writeHead(500).end('down'); return; }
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
  beforeEach(async () => { await cleanAll(t); intentions.length = 0; failIntentions = false; });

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

  const base = (id: string) => `/api/v1/restaurants/${id}/subscription`;

  it('preview: percent and fixed discounts, no redemption recorded, owner-only', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin).send({ code: 'TEN', percentOff: 10 }).expect(201);
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin).send({ code: 'FIFTY', amountOff: 50 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();

    const p1 = (await t.http.post(`${base(rest.id)}/coupon-preview`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'TEN' }).expect(200)).body;
    expect(p1).toMatchObject({ original: '199.00', discount: '19.90', total: '179.10', percentOff: 10, currency: 'EGP' });
    // lower-case and padded input finds the code
    const p2 = (await t.http.post(`${base(rest.id)}/coupon-preview`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: '  fifty ' }).expect(200)).body;
    expect(p2).toMatchObject({ discount: '50.00', total: '149.00' });
    expect(p2.couponId).toBeUndefined();
    expect(await t.prisma.couponRedemption.count()).toBe(0);
    expect(intentions).toHaveLength(0);

    // preview and checkout agree
    const co = (await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'TEN' }).expect(201)).body;
    expect(Number(co.invoice.amount)).toBe(Number(p1.total));
    expect(intentions[0].amount).toBe(17910);

    // a user who is not a member of the restaurant cannot preview
    const staff = await registerAndLogin(t.http, 'staff@shop.com', 'Staff');
    await t.http.post(`${base(rest.id)}/coupon-preview`).set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'TEN' }).expect(404);
  });

  it('rejects 100% and out-of-range discounts at creation, keeps 1 and 99', async () => {
    const admin = await adminToken();
    const post = (b: Record<string, unknown>) => t.http.post('/api/v1/admin/coupons').set('Authorization', admin).send(b);
    const codeOf = (r: { body: { code?: string; error?: { code?: string } } }) => r.body.code ?? r.body.error?.code;
    for (const bad of [100, 101, 0, -5, 1000]) {
      expect(codeOf(await post({ code: `BAD${bad}`, percentOff: bad }).expect(400))).toBe('COUPON_PERCENT_INVALID');
    }
    expect(codeOf(await post({ code: 'BADSTR', percentOff: '50' }).expect(400))).toBe('COUPON_PERCENT_INVALID');
    expect(codeOf(await post({ code: 'BADA0', amountOff: 0 }).expect(400))).toBe('COUPON_AMOUNT_INVALID');
    expect(codeOf(await post({ code: 'BADAN', amountOff: -10 }).expect(400))).toBe('COUPON_AMOUNT_INVALID');
    expect(codeOf(await post({ code: 'BADFRAC', percentOff: 10.5 }).expect(400))).toBe('COUPON_PERCENT_INVALID');
    await post({ code: 'EDGE1', percentOff: 1 }).expect(201);
    expect(codeOf(await post({ code: 'edge1', percentOff: 5 }).expect(400))).toBe('COUPON_CODE_TAKEN');
    await post({ code: 'EDGE99', percentOff: 99 }).expect(201);
    const list = await t.http.get('/api/v1/admin/coupons').set('Authorization', admin).expect(200);
    expect(list.body.map((c: { code: string }) => c.code).sort()).toEqual(['EDGE1', 'EDGE99']);
  });

  it('clear distinct errors: not found, inactive, expired, used, exhausted, zero total', async () => {
    const admin = await adminToken();
    const mk = (b: Record<string, unknown>) => t.http.post('/api/v1/admin/coupons').set('Authorization', admin).send(b).expect(201);
    const off = await mk({ code: 'OFF', percentOff: 10 });
    await mk({ code: 'OLD', percentOff: 10, expiresAt: '2020-01-01T00:00:00Z' });
    await mk({ code: 'ONCE', percentOff: 10, maxRedemptions: 1 });
    await mk({ code: 'FREE', amountOff: 9999 });
    await t.http.post(`/api/v1/admin/coupons/${off.body.id}/deactivate`).set('Authorization', admin).expect(201);
    const { rest, plan, auth } = await ownerSetup();
    const code = async (c: string) => (await t.http.post(`${base(rest.id)}/coupon-preview`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: c }).expect(400)).body;
    const codeOf = (b: { code?: string; error?: { code?: string } }) => b.code ?? b.error?.code;
    expect(codeOf(await code('NOPE'))).toBe('COUPON_NOT_FOUND');
    expect(codeOf(await code('OFF'))).toBe('COUPON_INACTIVE');
    expect(codeOf(await code('OLD'))).toBe('COUPON_EXPIRED');
    expect(codeOf(await code('FREE'))).toBe('COUPON_TOTAL_ZERO');

    // ONCE: used by this restaurant -> ALREADY_USED; used by another -> EXHAUSTED
    await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'ONCE' }).expect(201);
    expect(codeOf(await code('ONCE'))).toBe('COUPON_ALREADY_USED');
    const other = await registerAndLogin(t.http, 'other@shop.com');
    const rest2 = await createRestaurant(t.http, other.accessToken, 'Other Cafe');
    const b2 = (await t.http.post(`${base(rest2.id)}/coupon-preview`).set('Authorization', `Bearer ${other.accessToken}`)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'ONCE' }).expect(400)).body;
    expect(codeOf(b2)).toBe('COUPON_EXHAUSTED');
    // checkout rejects the same way and creates no invoice for a bad code
    const before = await t.prisma.invoice.count();
    await t.http.post(`${base(rest2.id)}/checkout`).set('Authorization', `Bearer ${other.accessToken}`)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'FREE' }).expect(400);
    expect(await t.prisma.invoice.count()).toBe(before);
  });

  it('a provider outage does not burn the coupon', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin).send({ code: 'KEEP', percentOff: 20 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();
    failIntentions = true;
    await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'KEEP' });
    failIntentions = false;
    expect(await t.prisma.couponRedemption.count()).toBe(0);
    await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'KEEP' }).expect(201);
    expect(await t.prisma.couponRedemption.count()).toBe(1);
  });

  it('a failed payment releases the coupon; a paid one keeps it counted', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'RELEASE', percentOff: 50, maxRedemptions: 1 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();
    const other = await registerAndLogin(t.http, 'other2@shop.com');
    const rest2 = await createRestaurant(t.http, other.accessToken, 'Other Cafe 2');
    const otherAuth = `Bearer ${other.accessToken}`;
    const preview = (id: string, a: string) => t.http.post(`${base(id)}/coupon-preview`).set('Authorization', a)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'RELEASE' });

    const co = (await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'RELEASE' }).expect(201)).body;
    expect(co.invoice.amount).toBe('99.5');
    expect(await t.prisma.couponRedemption.count()).toBe(1);
    // while the checkout is open the single use is taken
    expect((await preview(rest2.id, otherAuth)).status).toBe(400);

    // payment fails: webhook for the exact discounted amount with success=false
    const failed = webhookObj({ special_reference: co.invoice.id, amount_cents: 9950, success: false, id: 900002 });
    const res = await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${paymobHmac(failed, 'test-paymob-hmac-secret')}`).send({ obj: failed });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('failed');
    expect(await t.prisma.couponRedemption.count()).toBe(0);
    const sub = (await t.http.get(`${base(rest.id)}`).set('Authorization', auth).expect(200)).body;
    expect(sub.status).not.toBe('ACTIVE');
    // the cap is free again and the same restaurant can retry
    expect((await preview(rest2.id, otherAuth)).status).toBe(200);
    const retry = (await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'RELEASE' }).expect(201)).body;

    // payment succeeds: the redemption stays and the cap is used up
    const ok = webhookObj({ special_reference: retry.invoice.id, amount_cents: 9950, id: 900003 });
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${paymobHmac(ok, 'test-paymob-hmac-secret')}`).send({ obj: ok }).expect(200);
    expect(await t.prisma.couponRedemption.count()).toBe(1);
    expect((await preview(rest2.id, otherAuth)).status).toBe(400);
  });

  it('an abandoned payment hold expires after 2 hours; a paid invoice never expires; the retry works', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'HOLD', percentOff: 50, maxRedemptions: 1 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();
    const other = await registerAndLogin(t.http, 'other3@shop.com');
    const rest2 = await createRestaurant(t.http, other.accessToken, 'Other Cafe 3');
    const otherAuth = `Bearer ${other.accessToken}`;
    const preview = (id: string, a: string) => t.http.post(`${base(id)}/coupon-preview`).set('Authorization', a)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'HOLD' });
    const checkout = (id: string, a: string) => t.http.post(`${base(id)}/checkout`).set('Authorization', a)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'HOLD' });
    const age = (minutes: number) => t.prisma.couponRedemption.updateMany({ data: { redeemedAt: new Date(Date.now() - minutes * 60_000) } });

    const co = (await checkout(rest.id, auth).expect(201)).body;
    expect((await preview(rest2.id, otherAuth)).status).toBe(400);

    // 119 minutes: the hold is still valid
    await age(119);
    expect((await preview(rest2.id, otherAuth)).status).toBe(400);
    expect(await t.prisma.couponRedemption.count()).toBe(1);

    // 121 minutes, invoice still PENDING: released for everyone, and the same restaurant can retry
    await age(121);
    expect((await preview(rest2.id, otherAuth)).status).toBe(200);
    expect(await t.prisma.couponRedemption.count()).toBe(0);
    expect((await t.prisma.invoice.findUniqueOrThrow({ where: { id: co.invoice.id } })).status).toBe('PENDING');
    const retry = (await checkout(rest.id, auth).expect(201)).body;
    expect(await t.prisma.couponRedemption.count()).toBe(1);

    // the retry gets paid: 3 days later the redemption is still counted
    const ok = webhookObj({ special_reference: retry.invoice.id, amount_cents: 9950, id: 910001 });
    await t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${paymobHmac(ok, 'test-paymob-hmac-secret')}`).send({ obj: ok }).expect(200);
    await age(3 * 24 * 60);
    expect((await preview(rest2.id, otherAuth)).status).toBe(400);
    expect(await t.prisma.couponRedemption.count()).toBe(1);
  });

  it('a late success webhook re-counts a released coupon and still activates the plan', async () => {
    const admin = await adminToken();
    await t.http.post('/api/v1/admin/coupons').set('Authorization', admin)
      .send({ code: 'LATE', percentOff: 50, maxRedemptions: 1 }).expect(201);
    const { rest, plan, auth } = await ownerSetup();
    const post = (o: Record<string, unknown>) => t.http.post(`/api/v1/billing/webhooks/paymob?hmac=${paymobHmac(o, 'test-paymob-hmac-secret')}`).send({ obj: o });

    // fail first (released), then a success for the SAME invoice arrives
    const co = (await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'LATE' }).expect(201)).body;
    expect((await post(webhookObj({ special_reference: co.invoice.id, amount_cents: 9950, success: false, id: 920001 }))).body.status).toBe('failed');
    expect(await t.prisma.couponRedemption.count()).toBe(0);
    const late = await post(webhookObj({ special_reference: co.invoice.id, amount_cents: 9950, id: 920002 }));
    expect(late.status).toBe(200);
    expect(late.body.status).toBe('paid');
    expect((await t.http.get(`${base(rest.id)}`).set('Authorization', auth).expect(200)).body.status).toBe('ACTIVE');
    expect(await t.prisma.couponRedemption.count()).toBe(1);
    expect((await t.prisma.couponRedemption.findFirstOrThrow()).invoiceId).toBe(co.invoice.id);

    // exceeding the cap is allowed here: another restaurant took the single use meanwhile
    const other = await registerAndLogin(t.http, 'other4@shop.com');
    const rest2 = await createRestaurant(t.http, other.accessToken, 'Other Cafe 4');
    await t.prisma.couponRedemption.deleteMany({});
    const co2 = (await t.http.post(`${base(rest2.id)}/checkout`).set('Authorization', `Bearer ${other.accessToken}`)
      .send({ planId: plan.id, interval: 'MONTHLY', couponCode: 'LATE' }).expect(201)).body;
    const co3 = (await t.http.post(`${base(rest.id)}/checkout`).set('Authorization', auth)
      .send({ planId: plan.id, interval: 'MONTHLY' }).expect(201)).body;
    expect(co2.invoice.id).not.toBe(co3.invoice.id);
    // an old failed+released invoice of `rest` paid late while the cap is full: still re-counted
    await t.prisma.invoice.update({ where: { id: co3.invoice.id }, data: { couponId: (await t.prisma.coupon.findFirstOrThrow()).id } });
    const lateOver = await post(webhookObj({ special_reference: co3.invoice.id, amount_cents: 19900, id: 920003 }));
    expect(lateOver.status).toBe(200);
    expect(await t.prisma.couponRedemption.count()).toBe(2);
  });
});
