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

    // builder writes work again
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
