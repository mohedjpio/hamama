/**
 * POST /auth/logout is public by design (the caller may have an expired access
 * token but still wants to kill the session), but it is not free: every call
 * hashes the token and touches the refresh-token row. Unthrottled, anyone could
 * drive that write path at will.
 */
import { TestApp, cleanAll, createTestApp, registerAndLogin } from './app.helper';

describe('logout is rate limited like the other public auth routes (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); await t.rateLimit.resetAll(); });

  it('accepts a normal logout, and stops the flood', async () => {
    const u = await registerAndLogin(t.http, 'logout@test.com');
    const first = await t.http.post('/api/v1/auth/logout').send({ refreshToken: u.refreshToken });
    // eslint-disable-next-line no-console
    console.log('LOGOUT first ->', first.status);

    const codes: number[] = [];
    for (let i = 0; i < 30; i++) {
      codes.push((await t.http.post('/api/v1/auth/logout').send({ refreshToken: 'x'.repeat(32) })).status);
    }
    const over = await t.http.post('/api/v1/auth/logout').send({ refreshToken: 'y'.repeat(32) });
    // eslint-disable-next-line no-console
    console.log('LOGOUT flood ->', [...new Set(codes)].join(','), '| 32nd ->', over.status);
    expect(first.status).toBe(204);
    expect(over.status).toBe(429);
  });
});
