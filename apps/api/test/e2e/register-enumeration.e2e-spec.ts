/**
 * Signing up with an address that already has an account must not tell the
 * caller anything about that account.
 *
 * register() answered 201 in both cases, but for an existing email it returned
 * the real user id and the stored display name, so anyone could confirm an
 * account and read its owner's name by trying to sign up. It also skipped the
 * login rate limit, so it could be tried at will.
 */
import { TestApp, cleanAll, createTestApp } from './app.helper';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('register does not enumerate accounts (e2e)', () => {
  let t: TestApp;

  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); await t.rateLimit.resetAll(); });

  const signup = (email: string, name: string) =>
    t.http.post('/api/v1/auth/register').send({ email, password: 'password123', name });

  it('a second signup for a taken address reveals neither its id nor its name', async () => {
    const first = await signup('taken@test.com', 'Original Name');
    expect(first.status).toBe(201);
    const realId = first.body.id as string;
    expect(realId).toMatch(UUID);

    const second = await signup('taken@test.com', 'Second Caller');
    // eslint-disable-next-line no-console
    console.log('REGISTER second ->', second.status, JSON.stringify(second.body));
    expect(second.status).toBe(201);
    expect(second.body.email).toBe('taken@test.com');
    // same shape as a real signup, so the two cannot be told apart
    expect(second.body.id).toMatch(UUID);
    expect(second.body.id).not.toBe(realId);
    expect(second.body.name).toBe('Second Caller');
    expect(JSON.stringify(second.body)).not.toContain('Original Name');
  });

  it('and the account it protected still works', async () => {
    await signup('taken2@test.com', 'Real Owner');
    await signup('taken2@test.com', 'Someone Else');
    const login = await t.http.post('/api/v1/auth/login').send({ email: 'taken2@test.com', password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.body.user.name).toBe('Real Owner');
  });

  it('register carries the same per-ip and per-email limit as login', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await signup('limit@test.com', 'L')).status);
    const eleventh = await signup('limit@test.com', 'L');
    // eslint-disable-next-line no-console
    console.log('REGISTER 10 ->', codes.join(','), '| 11th ->', eleventh.status);
    expect(eleventh.status).toBe(429);
  });
});
