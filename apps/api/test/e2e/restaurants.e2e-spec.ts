import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

describe('Restaurants, memberships, tenant isolation (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  it('creator becomes OWNER and sees the restaurant in their list', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Pizza Palace');
    expect(rest.slug).toBe('pizza-palace');

    const list = await t.http.get('/api/v1/restaurants')
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].role).toBe('OWNER');

    const me = await t.http.get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    expect(me.body.memberships[0].restaurant.slug).toBe('pizza-palace');
  });

  it('rejects duplicate and reserved slugs', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    await createRestaurant(t.http, owner.accessToken, 'Pizza Palace');
    const dup = await t.http.post('/api/v1/restaurants')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Pizza Palace Two', slug: 'pizza-palace' }).expect(409);
    expect(dup.body.code).toBe('SLUG_TAKEN');
    const reserved = await t.http.post('/api/v1/restaurants')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Admin', slug: 'admin' }).expect(400);
    expect(reserved.body.code).toBe('SLUG_INVALID');
  });

  it('cross-tenant: a non-member gets 404 (existence not disclosed)', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const outsider = await registerAndLogin(t.http, 'outsider@b.com');
    const rest = await createRestaurant(t.http, owner.accessToken);

    const res = await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${outsider.accessToken}`).expect(404);
    expect(res.body.code).toBe('RESTAURANT_NOT_FOUND');

    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({ name: 'Hijacked' }).expect(404);

    await t.http.get(`/api/v1/restaurants/${rest.id}/staff`)
      .set('Authorization', `Bearer ${outsider.accessToken}`).expect(404);

    const unchanged = await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    expect(unchanged.body.name).toBe('Pizza Palace');
  });

  it('role enforcement: CASHIER can read but not update; MANAGER can update but not manage staff', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const rest = await createRestaurant(t.http, owner.accessToken);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cashier@a.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'manager@a.com');

    await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${cashier.accessToken}`).expect(200);
    const s = await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${cashier.accessToken}`)
      .send({ name: 'Cashier Rename' }).expect(403);
    expect(s.body.code).toBe('FORBIDDEN_ROLE');
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${manager.accessToken}`)
      .send({ name: 'Manager Rename' }).expect(200);
    await t.http.post(`/api/v1/restaurants/${rest.id}/staff/invites`)
      .set('Authorization', `Bearer ${manager.accessToken}`)
      .send({ email: 'x@a.com', role: 'KITCHEN' }).expect(403);
    await t.http.get(`/api/v1/restaurants/${rest.id}/staff`)
      .set('Authorization', `Bearer ${manager.accessToken}`).expect(403);
  });

  it('removing a member revokes access; the last OWNER cannot be removed', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const rest = await createRestaurant(t.http, owner.accessToken);
    const member = await addStaff(t, rest.id, 'CASHIER', 'member@a.com');

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/staff`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    expect(list.body.members).toHaveLength(2);

    await t.http.delete(`/api/v1/restaurants/${rest.id}/staff/members/${member.userId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(204);
    await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${member.accessToken}`).expect(404);

    const last = await t.http.delete(`/api/v1/restaurants/${rest.id}/staff/members/${owner.userId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(409);
    expect(last.body.code).toBe('LAST_OWNER');
  });

  it('unauthenticated requests are rejected before tenant checks', async () => {
    const res = await t.http.get('/api/v1/restaurants/00000000-0000-0000-0000-000000000000')
      .expect(401);
    expect(res.body.code).toBe('AUTH_TOKEN_MISSING');
  });

  it('composite FK blocks cross-tenant child links at the database level', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const other = await registerAndLogin(t.http, 'owner@b.com');
    const restA = await createRestaurant(t.http, owner.accessToken, 'Place A');
    const restB = await createRestaurant(t.http, other.accessToken, 'Place B');

    // Seed a menu+category under tenant A, then try to attach a product that
    // pairs tenant A's category with tenant B's restaurant_id.
    const menuA = await t.prisma.menu.create({
      data: { restaurantId: restA.id, name: 'Main' },
    });
    const catA = await t.prisma.category.create({
      data: { restaurantId: restA.id, menuId: menuA.id, name: 'Mains' },
    });
    await expect(
      t.prisma.product.create({
        data: {
          restaurantId: restB.id, // wrong tenant on purpose
          categoryId: catA.id,
          name: 'Cross-tenant product',
          basePrice: 10,
        },
      }),
    ).rejects.toThrow();
  });
});
