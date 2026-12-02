import { TestApp, cleanAll, createTestApp } from './app.helper';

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
});
