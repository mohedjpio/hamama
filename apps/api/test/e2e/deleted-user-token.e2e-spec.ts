/**
 * A token for a user who no longer exists must be refused, not carried into the
 * handlers.
 *
 * Deleting a user left their access token valid until it expired: the guard only
 * checked the signature, so handlers that assume the user row exists failed with
 * a 500 (/auth/me, POST /restaurants) or quietly answered an empty list.
 */
import { TestApp, cleanAll, createTestApp, registerAndLogin } from './app.helper';

describe("a deleted user's token is refused (e2e)", () => {
  let t: TestApp;

  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); await t.rateLimit.resetAll(); });

  it('answers 401 on every authenticated route once the user is gone', async () => {
    const gone = await registerAndLogin(t.http, 'gone@test.com');
    const auth = `Bearer ${gone.accessToken}`;

    // it works while the user exists
    expect((await t.http.get('/api/v1/auth/me').set('Authorization', auth)).status).toBe(200);

    await t.prisma.user.delete({ where: { id: gone.userId } });

    const me = await t.http.get('/api/v1/auth/me').set('Authorization', auth);
    const create = await t.http.post('/api/v1/restaurants').set('Authorization', auth).send({ name: 'Ghost' });
    const list = await t.http.get('/api/v1/restaurants').set('Authorization', auth);
    // eslint-disable-next-line no-console
    console.log('DELETED USER /auth/me ->', me.status, '| POST /restaurants ->', create.status, '| GET /restaurants ->', list.status);
    expect(me.status).toBe(401);
    expect(create.status).toBe(401);
    expect(list.status).toBe(401);
  });

  it('a live token still works', async () => {
    const live = await registerAndLogin(t.http, 'live@test.com');
    const res = await t.http.get('/api/v1/auth/me').set('Authorization', `Bearer ${live.accessToken}`);
    expect(res.status).toBe(200);
  });
});
