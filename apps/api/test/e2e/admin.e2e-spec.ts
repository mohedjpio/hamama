import { TestApp, cleanAll, createRestaurant, createTestApp, makePlatformAdmin, registerAndLogin } from './app.helper';

describe('Platform admin APIs + audit log (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function adminAndOwner() {
    const admin = await registerAndLogin(t.http, 'root@platform.com', 'Root');
    await makePlatformAdmin(t.prisma, admin.userId);
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Admin Bistro');
    return { admin, owner, rest };
  }

  it('non-admin gets 403 on every admin endpoint', async () => {
    const { owner, rest } = await adminAndOwner();
    await t.http.get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(403);
    await t.http.get('/api/v1/admin/restaurants')
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(403);
    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`)
      .set('Authorization', `Bearer ${owner.accessToken}`).send({}).expect(403);
    await t.http.get('/api/v1/admin/overview').expect(401);
  });

  it('platform-stats: totals, daily series, top restaurants; 403 for non-admin', async () => {
    const { admin, owner, rest } = await adminAndOwner();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
    const menu = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set(auth(owner.accessToken)).send({ name: 'Main' }).expect(201);
    const cat = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.body.id}/categories`).set(auth(owner.accessToken)).send({ name: 'Mains' }).expect(201);
    const prod = await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.body.id}/products`).set(auth(owner.accessToken)).send({ name: 'Fries', basePrice: 50 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.body.id}/publish`).set(auth(owner.accessToken)).expect(201);
    await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
      type: 'PICKUP', customerName: 'Al', customerPhone: '01099998888', items: [{ productId: prod.body.id, quantity: 2 }],
    }).expect(201);

    const res = await t.http.get('/api/v1/admin/platform-stats?days=7').set(auth(admin.accessToken)).expect(200);
    expect(res.body.totals).toMatchObject({ restaurants: 1, users: 2, orders: 1, revenue: 100 });
    expect(res.body.totals.subscriptionsByStatus).toEqual({ TRIAL: 1 });
    expect(res.body.topRestaurants[0]).toMatchObject({ id: rest.id, slug: rest.slug, orders: 1, revenue: 100 });
    expect(res.body.series).toHaveLength(7);
    const today = new Date().toISOString().slice(0, 10);
    expect(res.body.series.find((r: { date: string }) => r.date === today))
      .toMatchObject({ orders: 1, revenue: 100, newRestaurants: 1, newUsers: 2 });

    await t.http.get('/api/v1/admin/platform-stats').set(auth(owner.accessToken)).expect(403);
    await t.http.get('/api/v1/admin/platform-stats').expect(401);
  });

  it('admin lists restaurants with owner + subscription, filters by query', async () => {
    const { admin, rest } = await adminAndOwner();
    const res = await t.http.get('/api/v1/admin/restaurants?query=admin%20bistro')
      .set('Authorization', `Bearer ${admin.accessToken}`).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      id: rest.id, slug: rest.slug,
      owner: { email: 'owner@shop.com' },
      subscription: { status: 'TRIAL', plan: 'Starter' },
    });
    const none = await t.http.get('/api/v1/admin/restaurants?query=zzz-no-match')
      .set('Authorization', `Bearer ${admin.accessToken}`).expect(200);
    expect(none.body).toHaveLength(0);
  });

  it('suspend blocks builder writes; unsuspend restores TRIAL; audit log records both', async () => {
    const { admin, owner, rest } = await adminAndOwner();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    const suspended = await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`)
      .set(auth(admin.accessToken)).send({ reason: 'chargeback' }).expect(201);
    expect(suspended.body.status).toBe('SUSPENDED');

    // builder write blocked while suspended
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set(auth(owner.accessToken)).send({ name: 'Blocked' }).expect(403);

    // double suspend rejected
    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`)
      .set(auth(admin.accessToken)).send({}).expect(400);

    const restored = await t.http.post(`/api/v1/admin/restaurants/${rest.id}/unsuspend`)
      .set(auth(admin.accessToken)).expect(201);
    expect(restored.body.status).toBe('TRIAL');

    // public menu is offline for customers while suspended (menu published below)
    // and comes back after unsuspend.
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set(auth(owner.accessToken)).send({ name: 'Works again' }).expect(201);

    const audit = await t.http.get('/api/v1/admin/audit-log')
      .set(auth(admin.accessToken)).expect(200);
    expect(audit.body).toHaveLength(2);
    expect(audit.body[0]).toMatchObject({
      action: 'restaurants.unsuspend', targetType: 'restaurant', targetId: rest.id,
      adminEmail: 'root@platform.com',
    });
    expect(audit.body[1]).toMatchObject({ action: 'restaurants.suspend', targetId: rest.id });
    expect(audit.body[1].metadata.reason).toBe('chargeback');
  });

  it('suspend takes the public menu offline; unsuspend restores it', async () => {
    const { admin, owner, rest } = await adminAndOwner();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    // publish a menu so the public page exists
    const menu = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set(auth(owner.accessToken)).send({ name: 'Main' }).expect(201);
    const cat = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.body.id}/categories`)
      .set(auth(owner.accessToken)).send({ name: 'Dishes' }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.body.id}/products`)
      .set(auth(owner.accessToken)).send({ name: 'Dish', basePrice: 10 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.body.id}/publish`)
      .set(auth(owner.accessToken)).expect(201);

    await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);

    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`)
      .set(auth(admin.accessToken)).send({}).expect(201);
    await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(404);

    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/unsuspend`)
      .set(auth(admin.accessToken)).expect(201);
    await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
  });

  it('admin management: grant, list, revoke with self-revoke blocked', async () => {
    const { admin } = await adminAndOwner();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    const roles = await t.http.get('/api/v1/admin/roles').set(auth(admin.accessToken)).expect(200);
    const role = roles.body.find((r: { name: string }) => r.name === 'superadmin');
    expect(role).toBeTruthy();

    await t.http.post('/api/v1/admin/admins')
      .set(auth(admin.accessToken)).send({ email: 'owner@shop.com', roleId: role.id }).expect(201);
    const list = await t.http.get('/api/v1/admin/admins').set(auth(admin.accessToken)).expect(200);
    expect(list.body.map((a: { email: string }) => a.email)).toContain('owner@shop.com');

    // the new admin can now read admin endpoints
    const newAdmin = await t.http.post('/api/v1/auth/login').send({ email: 'owner@shop.com', password: 'password123' }).expect(200);
    await t.http.get('/api/v1/admin/overview').set(auth(newAdmin.body.accessToken)).expect(200);

    // self-revoke blocked
    const me = list.body.find((a: { email: string }) => a.email === 'root@platform.com');
    await t.http.post(`/api/v1/admin/admins/${me.userId}/revoke`).set(auth(admin.accessToken)).expect(400);

    // revoke the new admin; access gone
    const other = list.body.find((a: { email: string }) => a.email === 'owner@shop.com');
    await t.http.post(`/api/v1/admin/admins/${other.userId}/revoke`).set(auth(admin.accessToken)).expect(201);
    await t.http.get('/api/v1/admin/overview').set(auth(newAdmin.body.accessToken)).expect(403);
  });

  it('subscription actions: extend trial, change plan, activate + plans listing', async () => {
    const { admin, rest } = await adminAndOwner();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    const plans = await t.http.get('/api/v1/admin/plans').set(auth(admin.accessToken)).expect(200);
    expect(plans.body.length).toBeGreaterThan(0);

    const ext = await t.http.post(`/api/v1/admin/restaurants/${rest.id}/extend-trial`)
      .set(auth(admin.accessToken)).send({ days: 10 }).expect(201);
    expect(new Date(ext.body.trialEndsAt).getTime()).toBeGreaterThan(Date.now() + 9 * 24 * 3600 * 1000);

    const pro = plans.body.find((p: { code: string }) => p.code !== 'starter') ?? plans.body[0];
    const changed = await t.http.post(`/api/v1/admin/restaurants/${rest.id}/change-plan`)
      .set(auth(admin.accessToken)).send({ planId: pro.id }).expect(201);
    expect(changed.body.planId).toBe(pro.id);

    const act = await t.http.post(`/api/v1/admin/restaurants/${rest.id}/activate`)
      .set(auth(admin.accessToken)).send({}).expect(201);
    expect(act.body.status).toBe('ACTIVE');

    const audit = await t.http.get('/api/v1/admin/audit-log').set(auth(admin.accessToken)).expect(200);
    const actions = audit.body.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['subscriptions.extend_trial', 'subscriptions.change_plan', 'subscriptions.activate']));
  });

  it('platform analytics returns daily buckets and totals', async () => {
    const { admin } = await adminAndOwner();
    const res = await t.http.get('/api/v1/admin/analytics?days=14')
      .set('Authorization', `Bearer ${admin.accessToken}`).expect(200);
    expect(res.body.daily).toHaveLength(14);
    const today = new Date().toISOString().slice(0, 10);
    const todayBucket = res.body.daily.find((d: { date: string }) => d.date === today);
    expect(todayBucket.signups).toBeGreaterThanOrEqual(2);
    expect(todayBucket.restaurants).toBe(1);
    expect(res.body.totals.restaurants).toBe(1);
  });

  it('admin 2FA: setup, enable, login requires the code, wrong code rejected', async () => {
    const { admin } = await adminAndOwner();
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    const setup = await t.http.post('/api/v1/admin/2fa/setup').set(auth(admin.accessToken)).send({}).expect(201);
    expect(setup.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.body.uri).toContain('otpauth://totp/');

    // login still works without 2FA until enabled
    await t.http.post('/api/v1/auth/login').send({ email: 'root@platform.com', password: 'password123' }).expect(200)
      .expect((r) => { if (r.body.requiresTwoFactor) throw new Error('2FA should not be required yet'); });

    // enable with a fresh code from the same secret
    const { totpCode } = await import('../../src/common/totp.util');
    const code = totpCode(setup.body.secret);
    await t.http.post('/api/v1/admin/2fa/enable').set(auth(admin.accessToken)).send({ code }).expect(201);

    // login now returns the 2FA challenge, not tokens
    const challenge = await t.http.post('/api/v1/auth/login').send({ email: 'root@platform.com', password: 'password123' }).expect(200);
    expect(challenge.body.requiresTwoFactor).toBe(true);
    expect(challenge.body.accessToken).toBeUndefined();

    // wrong code rejected (pick one that differs from the current valid code)
    const wrong = totpCode(setup.body.secret) === '000000' ? '000001' : '000000';
    await t.http.post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken: challenge.body.twoFactorToken, code: wrong }).expect(401);

    // right code logs in
    const done = await t.http.post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken: challenge.body.twoFactorToken, code: totpCode(setup.body.secret) }).expect(200);
    expect(done.body.accessToken).toBeTruthy();

    // token is one-shot
    await t.http.post('/api/v1/auth/login/2fa')
      .send({ twoFactorToken: challenge.body.twoFactorToken, code: totpCode(setup.body.secret) }).expect(401);
  });

  it('admin overview + users listing', async () => {
    const { admin } = await adminAndOwner();
    const overview = await t.http.get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${admin.accessToken}`).expect(200);
    expect(overview.body.restaurants).toBe(1);
    expect(overview.body.users).toBe(2);
    expect(overview.body.subscriptionsByStatus).toEqual({ TRIAL: 1 });

    const users = await t.http.get('/api/v1/admin/users?query=owner')
      .set('Authorization', `Bearer ${admin.accessToken}`).expect(200);
    expect(users.body).toHaveLength(1);
    expect(users.body[0]).toMatchObject({ email: 'owner@shop.com', restaurants: 1 });
  });
});
