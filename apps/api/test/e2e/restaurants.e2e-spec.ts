import { TestApp, cleanDatabase, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

describe('Restaurants, memberships, tenant isolation (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanDatabase(t.prisma); });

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

    await t.http.get(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${outsider.accessToken}`).expect(404);

    const unchanged = await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    expect(unchanged.body.name).toBe('Pizza Palace');
  });

  it('role enforcement: STAFF can read but not update; MANAGER can update but not manage members', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const staff = await registerAndLogin(t.http, 'staff@a.com');
    const manager = await registerAndLogin(t.http, 'manager@a.com');
    const rest = await createRestaurant(t.http, owner.accessToken);

    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'staff@a.com', role: 'STAFF' }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'manager@a.com', role: 'MANAGER' }).expect(201);

    // staff read ok
    await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${staff.accessToken}`).expect(200);
    // staff update forbidden
    const s = await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ name: 'Staff Rename' }).expect(403);
    expect(s.body.code).toBe('FORBIDDEN_ROLE');
    // manager update ok
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${manager.accessToken}`)
      .send({ name: 'Manager Rename' }).expect(200);
    // manager cannot manage members
    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${manager.accessToken}`)
      .send({ email: 'x@a.com', role: 'STAFF' }).expect(403);
  });

  it('membership lifecycle: add, change role, remove; duplicate add rejected', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const member = await registerAndLogin(t.http, 'member@a.com');
    const rest = await createRestaurant(t.http, owner.accessToken);

    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'member@a.com', role: 'STAFF' }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'member@a.com', role: 'STAFF' }).expect(409);

    await t.http.patch(`/api/v1/restaurants/${rest.id}/members/${member.userId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'MANAGER' }).expect(200);

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    expect(list.body).toHaveLength(2);

    await t.http.delete(`/api/v1/restaurants/${rest.id}/members/${member.userId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(204);
    await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${member.accessToken}`).expect(404);
  });

  it('the last OWNER cannot be demoted or removed', async () => {
    const owner = await registerAndLogin(t.http, 'owner@a.com');
    const rest = await createRestaurant(t.http, owner.accessToken);

    const demote = await t.http.patch(`/api/v1/restaurants/${rest.id}/members/${owner.userId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ role: 'STAFF' }).expect(409);
    expect(demote.body.code).toBe('LAST_OWNER');

    await t.http.delete(`/api/v1/restaurants/${rest.id}/members/${owner.userId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(409);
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
