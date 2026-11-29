import { TestApp, cleanDatabase, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

async function setupRestaurantWithMenu(t: TestApp) {
  const owner = await registerAndLogin(t.http, 'owner@m.com');
  const rest = await createRestaurant(t.http, owner.accessToken, 'Menu House');
  const menu = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
    .set('Authorization', `Bearer ${owner.accessToken}`)
    .send({ name: 'Main Menu' }).expect(201);
  return { owner, rest, menuId: menu.body.id as string };
}

describe('Menu builder (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanDatabase(t.prisma); });

  it('menu CRUD + publish rules: empty menu cannot publish; publish is exclusive', async () => {
    const { owner, rest, menuId } = await setupRestaurantWithMenu(t);

    // empty menu cannot publish
    const empty = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(400);
    expect(empty.body.code).toBe('MENU_EMPTY');

    // add a category, now publish works
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Mains' }).expect(201);
    const pub = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(201);
    expect(pub.body.status).toBe('PUBLISHED');

    // second menu: publishing it unpublishes the first (D-012)
    const menu2 = await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Drinks' }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu2.body.id}/categories`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Coffee' }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu2.body.id}/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(201);

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(200);
    const published = list.body.filter((m: { status: string }) => m.status === 'PUBLISHED');
    expect(published).toHaveLength(1);
    expect(published[0].name).toBe('Drinks');

    // unpublish
    const un = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu2.body.id}/unpublish`)
      .set('Authorization', `Bearer ${owner.accessToken}`).expect(201);
    expect(un.body.status).toBe('UNPUBLISHED');
  });

  it('categories: create, reorder, update, delete; reorder validates membership', async () => {
    const { owner, rest, menuId } = await setupRestaurantWithMenu(t);
    const auth = `Bearer ${owner.accessToken}`;
    const c1 = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', auth).send({ name: 'Starters' }).expect(201)).body;
    const c2 = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', auth).send({ name: 'Mains' }).expect(201)).body;
    const c3 = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', auth).send({ name: 'Desserts' }).expect(201)).body;
    expect([c1.sortOrder, c2.sortOrder, c3.sortOrder]).toEqual([0, 1, 2]);

    const re = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories/reorder`)
      .set('Authorization', auth).send({ orderedIds: [c3.id, c1.id, c2.id] }).expect(201);
    expect(re.body.map((c: { name: string }) => c.name)).toEqual(['Desserts', 'Starters', 'Mains']);

    // foreign id inside reorder is rejected
    const other = await registerAndLogin(t.http, 'other@m.com');
    const restB = await createRestaurant(t.http, other.accessToken, 'Other Place');
    const menuB = (await t.http.post(`/api/v1/restaurants/${restB.id}/menus`)
      .set('Authorization', `Bearer ${other.accessToken}`).send({ name: 'B' }).expect(201)).body;
    const catB = (await t.http.post(`/api/v1/restaurants/${restB.id}/menus/${menuB.id}/categories`)
      .set('Authorization', `Bearer ${other.accessToken}`).send({ name: 'Bcat' }).expect(201)).body;
    const bad = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories/reorder`)
      .set('Authorization', auth).send({ orderedIds: [c1.id, c2.id, catB.id] }).expect(400);
    expect(bad.body.code).toBe('REORDER_IDS_INVALID');

    await t.http.patch(`/api/v1/restaurants/${rest.id}/categories/${c1.id}`)
      .set('Authorization', auth).send({ isActive: false, nameEn: 'Appetizers' }).expect(200);
    await t.http.delete(`/api/v1/restaurants/${rest.id}/categories/${c3.id}`)
      .set('Authorization', auth).expect(204);

    // cross-tenant category access
    await t.http.patch(`/api/v1/restaurants/${rest.id}/categories/${catB.id}`)
      .set('Authorization', auth).send({ name: 'Hijack' }).expect(404);
  });

  it('products: full lifecycle, availability, reorder, move between categories', async () => {
    const { owner, rest, menuId } = await setupRestaurantWithMenu(t);
    const auth = `Bearer ${owner.accessToken}`;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', auth).send({ name: 'Pizza' }).expect(201)).body;
    const cat2 = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', auth).send({ name: 'Pasta' }).expect(201)).body;

    const p1 = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth)
      .send({ name: 'مارجريتا', nameEn: 'Margherita', basePrice: 85.5, description: 'طماطم وموتزاريلا' })
      .expect(201)).body;
    const p2 = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth)
      .send({ name: 'BBQ Chicken', basePrice: 120 }).expect(201)).body;

    const upd = await t.http.patch(`/api/v1/restaurants/${rest.id}/products/${p1.id}`)
      .set('Authorization', auth).send({ isAvailable: false, basePrice: 90 }).expect(200);
    expect(upd.body.isAvailable).toBe(false);

    const re = await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products/reorder`)
      .set('Authorization', auth).send({ orderedIds: [p2.id, p1.id] }).expect(201);
    expect(re.body[0].id).toBe(p2.id);

    const moved = await t.http.patch(`/api/v1/restaurants/${rest.id}/products/${p1.id}`)
      .set('Authorization', auth).send({ categoryId: cat2.id }).expect(200);
    expect(moved.body.categoryId).toBe(cat2.id);

    await t.http.delete(`/api/v1/restaurants/${rest.id}/products/${p2.id}`)
      .set('Authorization', auth).expect(204);
  });

  it('variants and modifier groups with min/max validation and attach/detach', async () => {
    const { owner, rest, menuId } = await setupRestaurantWithMenu(t);
    const auth = `Bearer ${owner.accessToken}`;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', auth).send({ name: 'Pizza' }).expect(201)).body;
    const product = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth).send({ name: 'Pizza', basePrice: 100 }).expect(201)).body;

    const v = (await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/variants`)
      .set('Authorization', auth).send({ name: 'وسط', nameEn: 'Medium', price: 120 }).expect(201)).body;
    await t.http.patch(`/api/v1/restaurants/${rest.id}/variants/${v.id}`)
      .set('Authorization', auth).send({ isAvailable: false }).expect(200);

    // min > max rejected
    await t.http.post(`/api/v1/restaurants/${rest.id}/modifier-groups`)
      .set('Authorization', auth)
      .send({ name: 'Bad', minSelections: 3, maxSelections: 1 }).expect(400);

    const group = (await t.http.post(`/api/v1/restaurants/${rest.id}/modifier-groups`)
      .set('Authorization', auth)
      .send({ name: 'إضافات', nameEn: 'Extras', minSelections: 0, maxSelections: 3 }).expect(201)).body;
    const opt = (await t.http.post(`/api/v1/restaurants/${rest.id}/modifier-groups/${group.id}/options`)
      .set('Authorization', auth)
      .send({ name: 'جبنة زيادة', nameEn: 'Extra cheese', priceAdjustment: 15 }).expect(201)).body;
    expect(opt.priceAdjustment).toBe('15');

    await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/modifier-groups`)
      .set('Authorization', auth).send({ groupId: group.id }).expect(201);

    const full = await t.http.get(`/api/v1/restaurants/${rest.id}/menus/${menuId}`)
      .set('Authorization', auth).expect(200);
    const prod = full.body.categories[0].products[0];
    expect(prod.modifierGroups[0].group.options[0].name).toBe('جبنة زيادة');

    await t.http.delete(`/api/v1/restaurants/${rest.id}/products/${product.id}/modifier-groups/${group.id}`)
      .set('Authorization', auth).expect(204);
    await t.http.delete(`/api/v1/restaurants/${rest.id}/modifier-options/${opt.id}`)
      .set('Authorization', auth).expect(204);
  });

  it('staff can read but cannot mutate the menu builder', async () => {
    const { owner, rest, menuId } = await setupRestaurantWithMenu(t);
    const staff = await registerAndLogin(t.http, 'staff@m.com');
    await t.http.post(`/api/v1/restaurants/${rest.id}/members`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'staff@m.com', role: 'STAFF' }).expect(201);

    await t.http.get(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', `Bearer ${staff.accessToken}`).expect(200);
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menuId}/categories`)
      .set('Authorization', `Bearer ${staff.accessToken}`)
      .send({ name: 'Nope' }).expect(403);
    expect(res.body.code).toBe('FORBIDDEN_ROLE');
  });
});
