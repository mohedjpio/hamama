import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { TestApp, cleanAll, createRestaurant, createTestApp, makePlatformAdmin, registerAndLogin, upgradeToPro } from './app.helper';

describe('Super admin plan management (e2e, real DB; Paymob is a local mock)', () => {
  let t: TestApp;
  let paymob: Server;
  let intentions: Array<Record<string, unknown>>;

  beforeAll(async () => {
    intentions = [];
    paymob = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        if (req.url === '/v1/intention/' && req.method === 'POST') {
          intentions.push(JSON.parse(body));
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: `int_${intentions.length}`, client_secret: `cs_${intentions.length}` }));
          return;
        }
        res.writeHead(404).end();
      });
    });
    await new Promise<void>((r) => paymob.listen(0, '127.0.0.1', r));
    process.env.PAYMOB_BASE_URL = `http://127.0.0.1:${(paymob.address() as AddressInfo).port}`;
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
    await new Promise<void>((r) => paymob.close(() => r()));
    delete process.env.PAYMOB_BASE_URL;
  });
  beforeEach(async () => { await cleanAll(t); intentions = []; });

  const bearer = (u: { accessToken: string }) => ({ Authorization: `Bearer ${u.accessToken}` });
  async function setup() {
    const admin = await registerAndLogin(t.http, 'root@platform.com', 'Root');
    await makePlatformAdmin(t.prisma, admin.userId);
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Plan Bistro');
    return { admin, owner, rest };
  }
  const newPlan = (over: Record<string, unknown> = {}) => ({
    code: 'growth', name: 'Growth', monthlyPrice: 299, annualPrice: 2990,
    maxProducts: 200, maxMenus: 20, maxTeamMembers: 1, maxStorageMb: 500,
    staffAccounts: true, analyticsEnabled: true, advancedCustomization: false, ...over,
  });

  it('only a platform admin with plans.manage may touch plans', async () => {
    const { admin, owner } = await setup();
    await t.http.get('/api/v1/admin/plans/all').set(bearer(owner)).expect(403);
    await t.http.post('/api/v1/admin/plans').set(bearer(owner)).send(newPlan()).expect(403);
    await t.http.get('/api/v1/admin/plans/all').expect(401);
    // An admin whose role lacks plans.manage is refused too.
    const limited = await registerAndLogin(t.http, 'limited@platform.com', 'Limited');
    const role = await t.prisma.platformRole.create({ data: { name: 'support', permissions: { create: [{ action: 'restaurants.read' }] } } });
    await t.prisma.platformAdmin.create({ data: { userId: limited.userId, roleId: role.id } });
    await t.http.get('/api/v1/admin/plans').set(bearer(limited)).expect(200); // the read-only dropdown list still works
    await t.http.get('/api/v1/admin/plans/all').set(bearer(limited)).expect(403);
    await t.http.post('/api/v1/admin/plans').set(bearer(limited)).send(newPlan()).expect(403);
    await t.http.get('/api/v1/admin/plans/all').set(bearer(admin)).expect(200);
  });

  it('creates a plan, lists it with subscriber counts, and writes an audit row', async () => {
    const { admin, rest } = await setup();
    const created = await t.http.post('/api/v1/admin/plans').set(bearer(admin)).send(newPlan()).expect(201);
    expect(created.body).toMatchObject({ code: 'growth', name: 'Growth', currency: 'EGP', isActive: true, staffAccounts: true, maxTeamMembers: 1 });
    expect(Number(created.body.monthlyPrice)).toBe(299);
    const all = (await t.http.get('/api/v1/admin/plans/all').set(bearer(admin)).expect(200)).body;
    expect(all.map((p: { code: string }) => p.code).sort()).toEqual(['growth', 'pro', 'starter']);
    expect(all.find((p: { code: string }) => p.code === 'starter').subscribers).toBe(1); // the trial restaurant
    expect(all.find((p: { code: string }) => p.code === 'growth').subscribers).toBe(0);
    // Owners see it in the public catalog right away.
    const catalog = (await t.http.get('/api/v1/plans').expect(200)).body;
    expect(catalog.map((p: { code: string }) => p.code)).toContain('growth');
    const audit = await t.prisma.adminAuditLog.findFirst({ where: { action: 'plans.create' } });
    expect(audit).toMatchObject({ targetType: 'plan', targetId: created.body.id, adminId: admin.userId });
    expect(rest.id).toBeTruthy();
  });

  it('validates input: code, price, limits, unknown fields, duplicate code', async () => {
    const { admin } = await setup();
    const post = (body: Record<string, unknown>) => t.http.post('/api/v1/admin/plans').set(bearer(admin)).send(body);
    await post(newPlan({ code: 'Bad Code' })).expect(400);
    await post(newPlan({ code: 'x' })).expect(400);
    await post(newPlan({ name: '' })).expect(400);
    await post(newPlan({ monthlyPrice: -1 })).expect(400);
    await post(newPlan({ monthlyPrice: 10.555 })).expect(400);
    await post(newPlan({ monthlyPrice: '12' })).expect(400);
    await post(newPlan({ annualPrice: 1e9 })).expect(400);
    await post(newPlan({ maxProducts: -5 })).expect(400);
    await post(newPlan({ maxProducts: 1.5 })).expect(400);
    await post(newPlan({ maxTeamMembers: 51 })).expect(400);
    await post(newPlan({ currency: 'egp' })).expect(400);
    await post(newPlan({ staffAccounts: 'yes' })).expect(400);
    await post(newPlan({ isActive: false })).expect(400); // not settable on create
    await post(newPlan({ code: 'pro' })).expect(400).expect((r) => expect(r.body.code).toBe('PLAN_CODE_TAKEN'));
    // null means unlimited and is accepted.
    const ok = await post(newPlan({ maxProducts: null, maxMenus: null })).expect(201);
    expect(ok.body.maxProducts).toBeNull();
    const id = ok.body.id;
    const patch = (body: Record<string, unknown>) => t.http.patch(`/api/v1/admin/plans/${id}`).set(bearer(admin)).send(body);
    await patch({}).expect(400).expect((r) => expect(r.body.code).toBe('NO_CHANGES'));
    await patch({ code: 'other' }).expect(400); // code is immutable
    await patch({ currency: 'USD' }).expect(400); // currency is immutable
    await patch({ monthlyPrice: -3 }).expect(400);
    await t.http.patch('/api/v1/admin/plans/not-a-uuid').set(bearer(admin)).send({ name: 'x' }).expect(400);
    await t.http.patch('/api/v1/admin/plans/00000000-0000-4000-8000-000000000000').set(bearer(admin)).send({ name: 'x' }).expect(404);
  });

  it('price edit applies to new invoices only; limits and features apply to current subscribers', async () => {
    const { admin, owner, rest } = await setup();
    const pro = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });
    await upgradeToPro(t.prisma, rest.id);
    // An invoice issued before the price change keeps its amount.
    const before = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`).set(bearer(owner))
      .send({ planId: pro.id, interval: 'MONTHLY' }).expect(201)).body;
    expect(Number(before.invoice.amount)).toBe(499);

    const edited = await t.http.patch(`/api/v1/admin/plans/${pro.id}`).set(bearer(admin))
      .send({ monthlyPrice: 599, annualPrice: 5990, maxProducts: 77, advancedCustomization: false }).expect(200);
    expect(Number(edited.body.monthlyPrice)).toBe(599);

    const invOld = await t.prisma.invoice.findUniqueOrThrow({ where: { id: before.invoice.id } });
    expect(Number(invOld.amount)).toBe(499);
    const after = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`).set(bearer(owner))
      .send({ planId: pro.id, interval: 'MONTHLY' }).expect(201)).body;
    expect(Number(after.invoice.amount)).toBe(599);
    const annual = (await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`).set(bearer(owner))
      .send({ planId: pro.id, interval: 'ANNUAL' }).expect(201)).body;
    expect(Number(annual.invoice.amount)).toBe(5990);
    expect(intentions.at(-1)?.amount).toBe(599000);

    // The current subscriber sees the new limits straight away.
    const s = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`).set(bearer(owner)).expect(200)).body;
    expect(s.plan).toMatchObject({ code: 'pro', maxProducts: 77, advancedCustomization: false });

    const a = await t.prisma.adminAuditLog.findFirstOrThrow({ where: { action: 'plans.update' } });
    const changes = (a.metadata as { changes: Record<string, { from: string | null; to: string | null }> }).changes;
    expect(changes.monthlyPrice).toEqual({ from: '499', to: '599' });
    expect(changes.maxProducts).toEqual({ from: null, to: '77' });
    expect(changes.advancedCustomization).toEqual({ from: 'true', to: 'false' });
    expect(changes.name).toBeUndefined();
  });

  it('turning staffAccounts off disables staff for current Pro subscribers; turning it on restores them', async () => {
    const { admin, owner, rest } = await setup();
    const pro = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });
    await upgradeToPro(t.prisma, rest.id);
    const invite = () => t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set(bearer(owner)).send({ email: 'k@shop.com', role: 'KITCHEN' });
    await invite().expect(201);
    await t.http.patch(`/api/v1/admin/plans/${pro.id}`).set(bearer(admin)).send({ staffAccounts: false }).expect(200);
    await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set(bearer(owner)).send({ email: 'm@shop.com', role: 'MANAGER' }).expect(403);
    await t.http.patch(`/api/v1/admin/plans/${pro.id}`).set(bearer(admin)).send({ staffAccounts: true }).expect(200);
    await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set(bearer(owner)).send({ email: 'm@shop.com', role: 'MANAGER' }).expect(201);
  });

  it('deactivate stops new sales; existing subscribers keep the plan; starter is protected; reactivate works', async () => {
    const { admin, owner, rest } = await setup();
    const pro = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });
    const starter = await t.prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    await upgradeToPro(t.prisma, rest.id);

    await t.http.post(`/api/v1/admin/plans/${pro.id}/deactivate`).set(bearer(admin)).expect(201);
    const catalog = (await t.http.get('/api/v1/plans').expect(200)).body;
    expect(catalog.map((p: { code: string }) => p.code)).toEqual(['starter']);
    const adminList = (await t.http.get('/api/v1/admin/plans').set(bearer(admin)).expect(200)).body;
    expect(adminList.map((p: { code: string }) => p.code)).toEqual(['starter']);
    const all = (await t.http.get('/api/v1/admin/plans/all').set(bearer(admin)).expect(200)).body;
    expect(all.find((p: { code: string }) => p.code === 'pro')).toMatchObject({ isActive: false, subscribers: 1 });

    // No new sale on it...
    await t.http.post(`/api/v1/restaurants/${rest.id}/subscription/checkout`).set(bearer(owner))
      .send({ planId: pro.id, interval: 'MONTHLY' }).expect(400).expect((r) => expect(r.body.code).toBe('PLAN_NOT_FOUND'));
    // ...and no admin move onto it, but the existing subscriber keeps plan, status and staff.
    const s = (await t.http.get(`/api/v1/restaurants/${rest.id}/subscription`).set(bearer(owner)).expect(200)).body;
    expect(s.plan.code).toBe('pro');
    expect(s.status).toBe('ACTIVE');
    await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set(bearer(owner)).send({ email: 'k@shop.com', role: 'KITCHEN' }).expect(201);

    await t.http.post(`/api/v1/admin/plans/${starter.id}/deactivate`).set(bearer(admin)).expect(400)
      .expect((r) => expect(r.body.code).toBe('PLAN_PROTECTED'));
    await t.http.post(`/api/v1/admin/plans/${pro.id}/activate`).set(bearer(admin)).expect(201);
    const back = (await t.http.get('/api/v1/plans').expect(200)).body;
    expect(back.map((p: { code: string }) => p.code)).toEqual(['starter', 'pro']);
    const actions = (await t.prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'asc' } })).map((a) => a.action);
    expect(actions).toEqual(['plans.deactivate', 'plans.activate']);
  });
});
