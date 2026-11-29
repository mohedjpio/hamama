import { TestApp, cleanDatabase, createTestApp, registerAndLogin } from './app.helper';

describe('Auth (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanDatabase(t.prisma); });

  it('registers and logs in', async () => {
    const reg = await t.http.post('/api/v1/auth/register')
      .send({ email: 'owner@test.com', password: 'password123', name: 'Owner' })
      .expect(201);
    expect(reg.body.email).toBe('owner@test.com');

    const login = await t.http.post('/api/v1/auth/login')
      .send({ email: 'owner@test.com', password: 'password123' })
      .expect(200);
    expect(login.body.accessToken).toBeTruthy();
    expect(login.body.refreshToken).toBeTruthy();
  });

  it('rejects wrong password with a generic 401', async () => {
    await registerAndLogin(t.http, 'owner@test.com');
    const res = await t.http.post('/api/v1/auth/login')
      .send({ email: 'owner@test.com', password: 'wrong-password' })
      .expect(401);
    expect(res.body.code).toBe('AUTH_INVALID_CREDENTIALS');
  });

  it('does not reveal whether an email exists at login or forgot-password', async () => {
    const a = await t.http.post('/api/v1/auth/login')
      .send({ email: 'ghost@test.com', password: 'whatever123' }).expect(401);
    expect(a.body.code).toBe('AUTH_INVALID_CREDENTIALS');
    await t.http.post('/api/v1/auth/password/forgot')
      .send({ email: 'ghost@test.com' }).expect(202);
  });

  it('register is uniform for an existing email (no enumeration)', async () => {
    await registerAndLogin(t.http, 'dup@test.com');
    const res = await t.http.post('/api/v1/auth/register')
      .send({ email: 'dup@test.com', password: 'password123', name: 'Dup' })
      .expect(201);
    expect(res.body.email).toBe('dup@test.com');
  });

  it('GET /auth/me returns user and memberships', async () => {
    const { accessToken } = await registerAndLogin(t.http, 'me@test.com');
    const res = await t.http.get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`).expect(200);
    expect(res.body.user.email).toBe('me@test.com');
    expect(res.body.memberships).toEqual([]);
  });

  it('rejects requests without a token', async () => {
    const res = await t.http.get('/api/v1/auth/me').expect(401);
    expect(res.body.code).toBe('AUTH_TOKEN_MISSING');
  });

  it('rotates refresh tokens and accepts the new one', async () => {
    const { refreshToken } = await registerAndLogin(t.http, 'rot@test.com');
    const r1 = await t.http.post('/api/v1/auth/refresh')
      .send({ refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(refreshToken);
    await t.http.post('/api/v1/auth/refresh')
      .send({ refreshToken: r1.body.refreshToken }).expect(200);
  });

  it('detects refresh token reuse and revokes the whole session family', async () => {
    const { refreshToken } = await registerAndLogin(t.http, 'thief@test.com');
    const r1 = await t.http.post('/api/v1/auth/refresh')
      .send({ refreshToken }).expect(200);
    // Attacker replays the stolen (already rotated) token:
    const replay = await t.http.post('/api/v1/auth/refresh')
      .send({ refreshToken }).expect(401);
    expect(replay.body.code).toBe('AUTH_REFRESH_REUSED');
    // The legitimate new token is now dead too:
    await t.http.post('/api/v1/auth/refresh')
      .send({ refreshToken: r1.body.refreshToken }).expect(401);
  });

  it('logout kills the session', async () => {
    const { refreshToken } = await registerAndLogin(t.http, 'bye@test.com');
    await t.http.post('/api/v1/auth/logout').send({ refreshToken }).expect(204);
    await t.http.post('/api/v1/auth/refresh').send({ refreshToken }).expect(401);
  });

  it('stores only hashes of refresh tokens', async () => {
    const { refreshToken } = await registerAndLogin(t.http, 'hash@test.com');
    const rows = await t.prisma.refreshToken.findMany();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(refreshToken.includes(row.tokenHash)).toBe(false);
    }
  });

  it('password reset flow: token works once, kills sessions, bad token rejected', async () => {
    const { refreshToken } = await registerAndLogin(t.http, 'reset@test.com');
    await t.http.post('/api/v1/auth/password/forgot')
      .send({ email: 'reset@test.com' }).expect(202);
    const token = t.mail.resetTokens.get('reset@test.com');
    expect(token).toBeTruthy();

    await t.http.post('/api/v1/auth/password/reset')
      .send({ token, newPassword: 'newpassword456' }).expect(204);
    // reuse rejected
    await t.http.post('/api/v1/auth/password/reset')
      .send({ token, newPassword: 'another789' }).expect(400);
    // old session dead
    await t.http.post('/api/v1/auth/refresh').send({ refreshToken }).expect(401);
    // new password works
    await t.http.post('/api/v1/auth/login')
      .send({ email: 'reset@test.com', password: 'newpassword456' }).expect(200);
    await t.http.post('/api/v1/auth/password/reset')
      .send({ token: 'bogus', newPassword: 'x'.repeat(10) }).expect(400);
  });

  it('email verification flow', async () => {
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'verify@test.com', password: 'password123', name: 'V' }).expect(201);
    const token = t.mail.verificationTokens.get('verify@test.com');
    expect(token).toBeTruthy();
    await t.http.post('/api/v1/auth/email/verify').send({ token }).expect(204);
    const user = await t.prisma.user.findUniqueOrThrow({ where: { email: 'verify@test.com' } });
    expect(user.emailVerifiedAt).not.toBeNull();
    await t.http.post('/api/v1/auth/email/verify').send({ token }).expect(400);
  });

  it('rejects malformed input (whitelist validation)', async () => {
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'not-an-email', password: 'short', name: '' }).expect(400);
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'ok@test.com', password: 'password123', name: 'Ok', isAdmin: true })
      .expect(400);
  });
});
