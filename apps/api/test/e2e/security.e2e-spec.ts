import { jest } from '@jest/globals';
import { TestApp, cleanAll, createRestaurant, createTestApp, makePlatformAdmin, registerAndLogin } from './app.helper';

describe('Security: rate limits on public token and webhook endpoints (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { process.env.PAYMOB_HMAC_SECRET = 'test-paymob-hmac-secret'; t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function flood(fn: () => Promise<{ status: number }>, n: number) {
    const statuses: number[] = [];
    for (let i = 0; i < n; i++) statuses.push((await fn()).status);
    return statuses;
  }

  it.each([
    ['password reset', () => t.http.post('/api/v1/auth/password/reset').send({ token: 'x'.repeat(40), newPassword: 'password123' })],
    ['email verify', () => t.http.post('/api/v1/auth/email/verify').send({ token: 'x'.repeat(40) })],
    ['refresh', () => t.http.post('/api/v1/auth/refresh').send({ refreshToken: 'x'.repeat(40) })],
    ['invite preview', () => t.http.get('/api/v1/invites/preview?token=' + 'x'.repeat(40))],
  ])('%s is rate limited per IP, with 429 after 30 calls in a minute', async (_n, call) => {
    const st = await flood(call, 34);
    expect(st.slice(0, 30).every((s) => s !== 429)).toBe(true);
    expect(st.slice(30).every((s) => s === 429)).toBe(true);
  });

  it('webhook flood: bad-signature calls store nothing and are throttled at 120 per minute', async () => {
    const st = await flood(
      () => t.http.post('/api/v1/billing/webhooks/paymob?hmac=deadbeef').send({ obj: { id: 1, success: true, special_reference: 'x' } }),
      125,
    );
    expect(st.slice(0, 120).every((s) => s === 400)).toBe(true);
    expect(st.slice(120).every((s) => s === 429)).toBe(true);
    expect(await t.prisma.paymentWebhookEvent.count()).toBe(0);
  });

  it('admin endpoints reject malformed bodies with 400 (never 500) and accept valid ones', async () => {
    const admin = await registerAndLogin(t.http, 'root@platform.com', 'Root');
    await makePlatformAdmin(t.prisma, admin.userId);
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Sec Bistro');
    const A = { Authorization: `Bearer ${admin.accessToken}` };
    const post = (url: string, body: unknown) => t.http.post(`/api/v1/admin/${url}`).set(A).send(body as object);

    await post('coupons', { code: 'OKCODE', percentOff: 10, expiresAt: 'not-a-date' }).expect(400);
    await post('coupons', { code: 'OKCODE', percentOff: 10, maxRedemptions: -3 }).expect(400);
    await post('coupons', { code: 'OKCODE', percentOff: 10, maxRedemptions: 1.5 }).expect(400);
    await post('coupons', { code: 'x', percentOff: 10 }).expect(400);
    await post('coupons', { code: 'bad code!', percentOff: 10 }).expect(400);
    await post('coupons', { code: 'OKCODE', percentOff: 10, extra: 1 }).expect(400);
    await post('coupons', { code: 'OKCODE', percentOff: 10, maxRedemptions: 5, expiresAt: '2030-01-01T00:00:00Z' }).expect(201);

    await post('roles', { name: 'r1', permissions: ['root.everything'] }).expect(400);
    await post('roles', { name: '', permissions: [] }).expect(400);
    await post('roles', { name: 'viewer', permissions: ['restaurants.read'] }).expect(201);

    await post('admins', { email: 'not-an-email', roleId: 'x' }).expect(400);
    await post('admins', { email: 'owner@shop.com', roleId: 'not-a-uuid' }).expect(400);

    await post('2fa/enable', { code: 'abc' }).expect(400);
    await post('2fa/enable', {}).expect(400);

    for (const days of [0, -1, 366, 1.5, 'abc', null]) await post(`restaurants/${rest.id}/extend-trial`, { days }).expect(400);
    await post(`restaurants/${rest.id}/extend-trial`, { days: 7 }).expect(201);

    await post(`restaurants/${rest.id}/change-plan`, { planId: 'nope' }).expect(400);
    await post(`restaurants/${rest.id}/change-plan`, {}).expect(400);
    await post(`restaurants/${rest.id}/suspend`, { reason: 'x'.repeat(501) }).expect(400);
    await post(`restaurants/${rest.id}/suspend`, { reason: 'abuse' }).expect(201);
  });

  it('request logs keep the path but never the query string (tokens, phones, signatures)', async () => {
    const lines: string[] = [];
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { lines.push(String(chunk)); return true; }) as never);
    try {
      await t.http.get('/api/v1/invites/preview?token=SECRETTOKEN123');
      await t.http.post('/api/v1/billing/webhooks/paymob?hmac=SECRETSIG456').send({ obj: {} });
    } finally { spy.mockRestore(); }
    const joined = lines.join('');
    expect(joined).toContain('/api/v1/invites/preview');
    expect(joined).not.toContain('SECRETTOKEN123');
    expect(joined).not.toContain('SECRETSIG456');
  });
});
