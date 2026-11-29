import { TestApp, cleanAll, createTestApp } from './app.helper';

describe('Auth rate limiting (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  it('the 11th login attempt for the same email is 429', async () => {
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'limited@test.com', password: 'password123', name: 'L' }).expect(201);
    let lastStatus = 0;
    for (let i = 0; i < 10; i++) {
      const res = await t.http.post('/api/v1/auth/login')
        .send({ email: 'limited@test.com', password: 'wrong-password' });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(401); // first 10 pass the limiter
    const res = await t.http.post('/api/v1/auth/login')
      .send({ email: 'limited@test.com', password: 'wrong-password' });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('RATE_LIMITED');
  }, 30_000);

  it('a different email is not affected', async () => {
    const res = await t.http.post('/api/v1/auth/login')
      .send({ email: 'other@test.com', password: 'wrong-password' });
    expect(res.status).toBe(401);
  });
});
