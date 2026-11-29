import { createTestApp, cleanAll, seedTestPlans, TestApp } from './app.helper';

/**
 * Per-user monthly cap on password emails (10/month, persisted in DB),
 * Resend transport stays mocked: the test mailer stub captures sends.
 */
describe('Password email monthly limit (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  const email = 'limit-test@example.com';

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    await seedTestPlans(t.prisma);
    await t.http.post('/api/v1/auth/register').send({ email, password: 'password123', name: 'Limit' }).expect(201);
  });
  afterAll(async () => { await t.app.close(); });

  const forgot = () =>
    t.http.post('/api/v1/auth/password/forgot').send({ email });

  it('allows 10 password emails per month, the 11th is a clear 429', async () => {
    for (let i = 0; i < 10; i++) {
      await t.rateLimit.resetAll(); // bypass the per-10-min auth limiter; we test the monthly cap
      await forgot().expect(202);
    }
    expect(t.mail.resetTokens.get(email)).toBeTruthy();
    const sent = (t.mail as unknown as { resetCount?: number });
    await t.rateLimit.resetAll();
    const res = await forgot().expect(429);
    expect(res.body.code).toBe('EMAIL_MONTHLY_LIMIT');
    expect(sent).toBeDefined();
  });

  it('a new month resets the cap', async () => {
    // Move the usage row back to last month: a fresh month must allow sends.
    await t.prisma.emailUsage.updateMany({
      where: {},
      data: { month: '2000-01' },
    });
    await t.rateLimit.resetAll();
    await forgot().expect(202);
  });

  it('does not reveal whether an email exists', async () => {
    await t.rateLimit.resetAll();
    const ghost = await t.http.post('/api/v1/auth/password/forgot').send({ email: 'ghost@example.com' });
    const real = await t.http.post('/api/v1/auth/password/forgot').send({ email });
    expect(ghost.status).toBe(202);
    expect(real.status).toBe(202);
    expect(ghost.body).toEqual(real.body); // identical shape, no enumeration
    expect(t.mail.resetTokens.get('ghost@example.com')).toBeUndefined(); // and nothing was "sent"
  });

  it('already-issued reset tokens still work after the cap is reached', async () => {
    const token = t.mail.resetTokens.get(email);
    expect(token).toBeTruthy();
    await t.http.post('/api/v1/auth/password/reset')
      .send({ token, newPassword: 'NewPassword1!' })
      .expect(204);
    const login = await t.http.post('/api/v1/auth/login')
      .send({ email, password: 'NewPassword1!' });
    expect(login.status).toBeLessThan(300);
  });
});
