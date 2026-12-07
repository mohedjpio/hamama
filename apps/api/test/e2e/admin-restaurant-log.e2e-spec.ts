import { TestApp, cleanAll, createRestaurant, createTestApp, makePlatformAdmin, makeRestrictedAdmin, registerAndLogin } from './app.helper';
import { SubscriptionsService } from '../../src/billing/subscriptions.service';

/**
 * The restaurant log: one timeline per restaurant, two sources.
 *
 * - Platform actions (source "admin") with before and after, written in the
 *   same transaction as the change.
 * - System events (source "system") raised from inside the tenant.
 * - Reads, coalesced to one row per admin + restaurant + minute.
 * - All of it behind restaurants.log.view, which no role holds by default.
 */
describe('Admin restaurant log (e2e, real DB)', () => {
  let t: TestApp;

  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const bearer = (u: { accessToken: string }) => ({ Authorization: `Bearer ${u.accessToken}` });
  const LOG = '/api/v1/admin/restaurant-log';

  async function setup() {
    const admin = await registerAndLogin(t.http, 'root@platform.com', 'Root');
    await makePlatformAdmin(t.prisma, admin.userId);
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Log Bistro');
    return { admin, owner, rest };
  }

  /** An admin whose role holds exactly these actions. */
  async function restrictedAdmin(email: string, actions: string[]) {
    const user = await registerAndLogin(t.http, email, 'Limited');
    await makeRestrictedAdmin(t.prisma, user.userId, actions);
    return user;
  }

  it('refuses the log to a platform admin without restaurants.log.view', async () => {
    const { admin, rest } = await setup();
    const limited = await restrictedAdmin('support@platform.com', ['restaurants.read']);
    const owner = await registerAndLogin(t.http, 'someone@shop.com', 'Someone');

    await t.http.get(LOG).set(bearer(limited)).expect(403);
    await t.http.get(`${LOG}?restaurantId=${rest.id}`).set(bearer(limited)).expect(403);
    // the superadmin role does not hold it by default either
    await t.http.get(LOG).set(bearer(admin)).expect(403);
    // and a normal user is not an admin at all
    await t.http.get(LOG).set(bearer(owner)).expect(403);
    await t.http.get(LOG).expect(401);
  });

  it('serves the log once the permission is on the role, and reports it through /admin/me', async () => {
    const { admin } = await setup();
    const limited = await restrictedAdmin('support2@platform.com', ['restaurants.read']);

    const before = await t.http.get('/api/v1/admin/me').set(bearer(limited)).expect(200);
    expect(before.body.permissions).toEqual(['restaurants.read']);
    expect(before.body.knownPermissions).toContain('restaurants.log.view');

    const admins = await t.http.get('/api/v1/admin/admins').set(bearer(admin)).expect(200);
    const support = { id: admins.body.find((a: { email: string }) => a.email === 'support2@platform.com').role.id };
    await t.http.patch(`/api/v1/admin/roles/${support.id}/permissions`).set(bearer(admin))
      .send({ permissions: ['restaurants.read', 'restaurants.log.view'] }).expect(200);

    const after = await t.http.get('/api/v1/admin/me').set(bearer(limited)).expect(200);
    expect(after.body.permissions).toContain('restaurants.log.view');
    await t.http.get(LOG).set(bearer(limited)).expect(200);
  });

  it('records a suspend with who, when, and before/after', async () => {
    const { admin, rest } = await setup();
    const logger = await restrictedAdmin('logger@platform.com', ['restaurants.log.view', 'restaurants.suspend']);

    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`).set(bearer(logger))
      .send({ reason: 'abuse report' }).expect(201);

    const res = await t.http.get(`${LOG}?restaurantId=${rest.id}`).set(bearer(logger)).expect(200);
    const entry = res.body.find((r: { action: string }) => r.action === 'restaurants.suspend');
    expect(entry).toBeTruthy();
    expect(entry.source).toBe('admin');
    expect(entry.adminId).toBe(logger.userId);
    expect(entry.adminEmail).toBe('logger@platform.com');
    expect(entry.metadata.reason).toBe('abuse report');
    expect(entry.metadata.before.status).not.toBe('SUSPENDED');
    expect(entry.metadata.after.status).toBe('SUSPENDED');
    // the subscription really is in the after state the log claims
    const sub = await t.prisma.subscription.findFirst({ where: { restaurantId: rest.id }, orderBy: { createdAt: 'desc' } });
    expect(sub?.status).toBe('SUSPENDED');
  });

  it('writes no row when the change itself is refused', async () => {
    const { admin, rest } = await setup();
    const logger = await restrictedAdmin('logger2@platform.com', ['restaurants.log.view', 'restaurants.suspend']);
    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`).set(bearer(logger)).send({}).expect(201);
    // second suspend is a 400 - and must leave the timeline alone
    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`).set(bearer(logger)).send({}).expect(400);
    const rows = await t.prisma.adminAuditLog.findMany({ where: { targetId: rest.id, action: 'restaurants.suspend' } });
    expect(rows).toHaveLength(1);
  });

  it('coalesces reads to one row per admin and restaurant per minute', async () => {
    const { admin, rest } = await setup();
    const logger = await restrictedAdmin('logger3@platform.com', ['restaurants.log.view']);

    await t.http.get(`${LOG}?restaurantId=${rest.id}`).set(bearer(logger)).expect(200);
    await t.http.get(`${LOG}?restaurantId=${rest.id}`).set(bearer(logger)).expect(200);
    await t.http.get(`${LOG}?restaurantId=${rest.id}`).set(bearer(logger)).expect(200);

    const rows = await t.prisma.adminAuditLog.findMany({
      where: { action: 'restaurants.log.view', targetId: rest.id, adminId: logger.userId },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].count).toBe(3);
    expect(rows[0].source).toBe('admin');
    expect(rows[0].dedupeKey).toContain(logger.userId);
  });

  it('records a 2FA setup, which used to write nothing', async () => {
    const { admin } = await setup();
    await t.http.post('/api/v1/admin/2fa/setup').set(bearer(admin)).expect(201);
    const rows = await t.prisma.adminAuditLog.findMany({ where: { action: 'admins.2fa_setup', adminId: admin.userId } });
    expect(rows).toHaveLength(1);
  });

  it('puts a system event on the same timeline as the admin actions', async () => {
    const { admin, rest } = await setup();
    const logger = await restrictedAdmin('logger4@platform.com', ['restaurants.log.view', 'restaurants.suspend']);

    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`).set(bearer(logger)).send({}).expect(201);

    // the lifecycle sweep runs the same ladder the cron job runs
    await t.prisma.subscription.updateMany({
      where: { restaurantId: rest.id },
      data: { status: 'TRIAL', trialEndsAt: new Date(Date.now() - 60_000) },
    });
    const sweep = t.app.get(SubscriptionsService);
    const result = await sweep.sweep(new Date());
    expect(result.expired).toBeGreaterThanOrEqual(1);

    const res = await t.http.get(`${LOG}?restaurantId=${rest.id}`).set(bearer(logger)).expect(200);
    const system = res.body.find((r: { action: string }) => r.action === 'subscriptions.expired');
    expect(system).toBeTruthy();
    expect(system.source).toBe('system');
    expect(system.adminId).toBeNull();
    expect(system.adminEmail).toBeNull();
    // both sources on one timeline, newest first
    const actions = res.body.map((r: { action: string }) => r.action);
    expect(actions).toContain('restaurants.suspend');
    expect(actions.indexOf('subscriptions.expired')).toBeLessThan(actions.indexOf('restaurants.suspend'));
  });

  it('the unfiltered log lists every restaurant, newest first', async () => {
    const { admin, rest } = await setup();
    const logger = await restrictedAdmin('logger5@platform.com', ['restaurants.log.view', 'restaurants.suspend']);
    await t.http.post(`/api/v1/admin/restaurants/${rest.id}/suspend`).set(bearer(logger)).send({}).expect(201);
    const res = await t.http.get(LOG).set(bearer(logger)).expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0].targetId).toBe(rest.id);
    const times = res.body.map((r: { createdAt: string }) => new Date(r.createdAt).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(admin.userId).toBeTruthy();
  });
});
