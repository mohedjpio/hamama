import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Plan limits refuse at the boundary, and they refuse BEFORE the row is written.
 * The existing suite proves the status code; these prove the database is
 * untouched, which is what a "limit" has to mean for a restaurant owner who
 * gets told "upgrade to add more".
 *
 * The second block fires the creates at the same moment: a limit checked by
 * counting and then inserting is only real if two requests landing together
 * cannot both pass it. Each of those tests asserts the final count is exactly
 * the cap, that the losers got a clean 403 rather than a 500, and that the
 * database agrees.
 *
 * Every test builds its own plan row and attaches the restaurant to it, so the
 * shared starter/pro plans are never mutated for other suites.
 */
function fakePngOfSize(bytes: number): Buffer {
  const buf = Buffer.alloc(bytes);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

describe('Plan limits (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function withPlan(limits: Record<string, unknown>, email = 'owner@shop.com') {
    const owner = await registerAndLogin(t.http, email, 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Limit Bistro');
    const plan = await t.prisma.plan.create({
      data: {
        code: `limit-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        name: 'Limit plan',
        monthlyPrice: 0,
        annualPrice: 0,
        staffAccounts: true,
        maxCouriers: 0,
        ...limits,
      } as never,
    });
    await t.prisma.subscription.updateMany({
      where: { restaurantId: rest.id },
      data: { planId: plan.id, status: 'ACTIVE' },
    });
    return { owner, rest, plan, auth: bearer(owner) };
  }

  /** Fire every request at once and collect the responses. */
  const allAtOnce = (reqs: PromiseLike<{ status: number; body: { code?: string } }>[]) =>
    Promise.all(reqs.map((r) => Promise.resolve(r)));

  it('maxProducts refuses the next product and writes nothing', async () => {
    const { rest, auth } = await withPlan({ maxProducts: 2, maxMenus: null });
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth).send({ name: 'M1' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`).set('Authorization', auth).send({ name: 'C1' }).expect(201)).body;
    for (const name of ['P1', 'P2']) {
      await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`).set('Authorization', auth).send({ name, basePrice: 10 }).expect(201);
    }
    const before = await t.prisma.product.count({ where: { restaurantId: rest.id } });
    expect(before).toBe(2);

    const over = await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth).send({ name: 'P3', basePrice: 10 }).expect(403);
    expect(over.body.code).toBe('SUBSCRIPTION_LIMIT');
    // refused before the insert: the row is not there
    expect(await t.prisma.product.count({ where: { restaurantId: rest.id } })).toBe(before);
    expect(await t.prisma.product.count({ where: { restaurantId: rest.id, name: 'P3' } })).toBe(0);
  });

  it('maxMenus refuses the next menu and writes nothing', async () => {
    const { rest, auth } = await withPlan({ maxMenus: 1, maxProducts: null });
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth).send({ name: 'M1' }).expect(201);
    const before = await t.prisma.menu.count({ where: { restaurantId: rest.id } });

    const over = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth).send({ name: 'M2' }).expect(403);
    expect(over.body.code).toBe('SUBSCRIPTION_LIMIT');
    expect(await t.prisma.menu.count({ where: { restaurantId: rest.id } })).toBe(before);
    expect(await t.prisma.menu.count({ where: { restaurantId: rest.id, name: 'M2' } })).toBe(0);
  });

  it('maxCouriers refuses the next courier invitation and writes neither an invite nor a member', async () => {
    const { rest, auth } = await withPlan({ maxCouriers: 1 });
    const invite = (email: string) =>
      t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', auth).send({ email, role: 'COURIER' });
    await invite('c1@shop.com').expect(201);
    const invitesBefore = await t.prisma.staffInvite.count({ where: { restaurantId: rest.id } });
    const membersBefore = await t.prisma.restaurantMember.count({ where: { restaurantId: rest.id } });

    const over = await invite('c2@shop.com').expect(403);
    expect(over.body.code).toBe('COURIER_LIMIT_REACHED');
    expect(await t.prisma.staffInvite.count({ where: { restaurantId: rest.id } })).toBe(invitesBefore);
    expect(await t.prisma.staffInvite.count({ where: { restaurantId: rest.id, email: 'c2@shop.com' } })).toBe(0);
    expect(await t.prisma.restaurantMember.count({ where: { restaurantId: rest.id } })).toBe(membersBefore);
  });

  it('maxTeamMembers refuses the next staff invitation, counting accounts and open invitations', async () => {
    const { rest, auth } = await withPlan({ maxTeamMembers: 2, maxCouriers: 1 });
    const invite = (email: string, role: string) =>
      t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', auth).send({ email, role });

    // one below the cap, then exactly at it
    await invite('m@shop.com', 'MANAGER').expect(201);
    await invite('c@shop.com', 'CASHIER').expect(201);
    const invitesBefore = await t.prisma.staffInvite.count({ where: { restaurantId: rest.id } });
    expect(invitesBefore).toBe(2);

    const over = await invite('k@shop.com', 'KITCHEN').expect(403);
    expect(over.body.code).toBe('SUBSCRIPTION_LIMIT');
    expect(await t.prisma.staffInvite.count({ where: { restaurantId: rest.id } })).toBe(invitesBefore);
    expect(await t.prisma.staffInvite.count({ where: { restaurantId: rest.id, email: 'k@shop.com' } })).toBe(0);

    // the owner is not a team member the plan sells, and couriers have their own
    // cap: a courier still fits while the team is full
    await invite('d@shop.com', 'COURIER').expect(201);
    const courierOver = await invite('e@shop.com', 'COURIER').expect(403);
    expect(courierOver.body.code).toBe('COURIER_LIMIT_REACHED');
  });

  it('maxStorageMb refuses an upload that would cross the quota and stores no media asset', async () => {
    const { rest, auth } = await withPlan({ maxStorageMb: 1 });
    const halfMb = fakePngOfSize(600 * 1024);
    await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`).set('Authorization', auth).attach('file', halfMb, 'a.png').expect(201);
    const before = await t.prisma.mediaAsset.count({ where: { restaurantId: rest.id } });

    const over = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth).attach('file', halfMb, 'b.png').expect(403);
    expect(over.body.code).toBe('STORAGE_QUOTA_EXCEEDED');
    expect(await t.prisma.mediaAsset.count({ where: { restaurantId: rest.id } })).toBe(before);
  });

  describe('two creates landing at the same moment cannot land one over the cap', () => {
    it('products', async () => {
      const { rest, auth } = await withPlan({ maxProducts: 2, maxMenus: null });
      const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth).send({ name: 'M1' }).expect(201)).body;
      const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`).set('Authorization', auth).send({ name: 'C1' }).expect(201)).body;
      await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`).set('Authorization', auth).send({ name: 'P1', basePrice: 10 }).expect(201);

      const results = await allAtOnce(Array.from({ length: 8 }, (_, i) =>
        t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
          .set('Authorization', auth).send({ name: `Race${i}`, basePrice: 10 })));

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 403 && r.body.code === 'SUBSCRIPTION_LIMIT')).toHaveLength(7);
      // no 500s: the losers got a refusal, not a crash
      expect(results.every((r) => r.status === 201 || r.status === 403)).toBe(true);
      expect(await t.prisma.product.count({ where: { restaurantId: rest.id } })).toBe(2);
    });

    it('menus', async () => {
      const { rest, auth } = await withPlan({ maxMenus: 2, maxProducts: null });
      const results = await allAtOnce(Array.from({ length: 5 }, (_, i) =>
        t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth).send({ name: `M${i}` })));

      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      expect(results.filter((r) => r.status === 403 && r.body.code === 'SUBSCRIPTION_LIMIT')).toHaveLength(3);
      expect(results.every((r) => r.status === 201 || r.status === 403)).toBe(true);
      expect(await t.prisma.menu.count({ where: { restaurantId: rest.id } })).toBe(2);
    });

    it('team members', async () => {
      const { rest, auth } = await withPlan({ maxTeamMembers: 1 });
      const results = await allAtOnce(['MANAGER', 'CASHIER', 'KITCHEN'].map((role, i) =>
        t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', auth).send({ email: `t${i}@shop.com`, role })));

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 403 && r.body.code === 'SUBSCRIPTION_LIMIT')).toHaveLength(2);
      expect(results.every((r) => r.status === 201 || r.status === 403)).toBe(true);
      expect(await t.prisma.staffInvite.count({ where: { restaurantId: rest.id } })).toBe(1);
      expect(await t.prisma.restaurantMember.count({ where: { restaurantId: rest.id } })).toBe(1); // the owner
    });

    it('couriers', async () => {
      const { rest, auth } = await withPlan({ maxCouriers: 1 });
      const results = await allAtOnce(Array.from({ length: 4 }, (_, i) =>
        t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`).set('Authorization', auth).send({ email: `k${i}@shop.com`, role: 'COURIER' })));

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 403 && r.body.code === 'COURIER_LIMIT_REACHED')).toHaveLength(3);
      expect(results.every((r) => r.status === 201 || r.status === 403)).toBe(true);
      expect(await t.prisma.staffInvite.count({ where: { restaurantId: rest.id } })).toBe(1);
    });

    it('storage quota', async () => {
      const { rest, auth } = await withPlan({ maxStorageMb: 1 });
      const halfMb = fakePngOfSize(600 * 1024);
      const results = await allAtOnce(Array.from({ length: 4 }, (_, i) =>
        t.http.post(`/api/v1/restaurants/${rest.id}/uploads`).set('Authorization', auth).attach('file', halfMb, `race-${i}.png`)));

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 403 && r.body.code === 'STORAGE_QUOTA_EXCEEDED')).toHaveLength(3);
      expect(results.every((r) => r.status === 201 || r.status === 403)).toBe(true);
      expect(await t.prisma.mediaAsset.count({ where: { restaurantId: rest.id } })).toBe(1);
    });
  });
});
