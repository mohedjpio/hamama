import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

describe('i18n (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  it('stores the register locale and defaults to ar', async () => {
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'fr@i.com', password: 'password123', name: 'Fr', locale: 'fr' }).expect(201);
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'def@i.com', password: 'password123', name: 'Def' }).expect(201);
    const fr = await t.prisma.user.findUnique({ where: { email: 'fr@i.com' } });
    const def = await t.prisma.user.findUnique({ where: { email: 'def@i.com' } });
    expect(fr?.locale).toBe('fr');
    expect(def?.locale).toBe('ar');
  });

  it('rejects an unsupported locale', async () => {
    await t.http.post('/api/v1/auth/register')
      .send({ email: 'de@i.com', password: 'password123', name: 'De', locale: 'de' }).expect(400);
  });

  it('restaurant locale accepts fr', async () => {
    const owner = await registerAndLogin(t.http, 'o@i.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Resto FR');
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`).send({ locale: 'fr' }).expect(200);
  });

  it('category/product French fields round-trip to the public menu; missing ones are null', async () => {
    const owner = await registerAndLogin(t.http, 'p@i.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Trilingual');
    const auth = `Bearer ${owner.accessToken}`;
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth).send({ name: 'M' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'حلويات', nameEn: 'Desserts', nameFr: 'Desserts FR' }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`).set('Authorization', auth)
      .send({ name: 'كنافة', nameFr: 'Kounafa', descriptionFr: 'Fondante', basePrice: 65 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`).set('Authorization', auth)
      .send({ name: 'أم علي', basePrice: 55 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`).set('Authorization', auth).expect(201);

    const res = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    const c = res.body.menu.categories[0];
    expect(c.nameFr).toBe('Desserts FR');
    const byName = Object.fromEntries(c.products.map((p: any) => [p.name, p]));
    expect(byName['كنافة'].nameFr).toBe('Kounafa');
    expect(byName['كنافة'].descriptionFr).toBe('Fondante');
    expect(byName['أم علي'].nameFr).toBeNull(); // client falls back fr -> en -> ar
    expect(byName['أم علي'].descriptionFr).toBeNull();
  });

  it('restaurant, menu, variant and modifier translations round-trip to the public menu', async () => {
    const owner = await registerAndLogin(t.http, 'tri@i.com');
    const auth = `Bearer ${owner.accessToken}`;
    const rest = (await t.http.post('/api/v1/restaurants').set('Authorization', auth)
      .send({
        name: 'مطعم النيل', nameEn: 'Nile House', nameFr: 'Maison du Nil',
        description: 'مشويات يومية', descriptionEn: 'Daily grills', descriptionFr: 'Grillades du jour',
      }).expect(201)).body;
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth)
      .send({ name: 'المنيو', nameEn: 'Main menu', nameFr: 'Menu principal' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'مشويات' }).expect(201)).body;
    const prod = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth).send({ name: 'كباب', basePrice: 120 }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/products/${prod.id}/variants`).set('Authorization', auth)
      .send({ name: 'نص', nameEn: 'Half', nameFr: 'Demi', price: 60 }).expect(201);
    const group = (await t.http.post(`/api/v1/restaurants/${rest.id}/modifier-groups`).set('Authorization', auth)
      .send({ name: 'إضافات', nameEn: 'Extras', nameFr: 'Suppléments', minSelections: 0, maxSelections: 2 }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/modifier-groups/${group.id}/options`).set('Authorization', auth)
      .send({ name: 'أرز', nameEn: 'Rice', nameFr: 'Riz', priceAdjustment: 10 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/products/${prod.id}/modifier-groups`).set('Authorization', auth)
      .send({ groupId: group.id }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`).set('Authorization', auth).expect(201);

    const res = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(res.body.restaurant.nameEn).toBe('Nile House');
    expect(res.body.restaurant.nameFr).toBe('Maison du Nil');
    expect(res.body.restaurant.descriptionFr).toBe('Grillades du jour');
    expect(res.body.menu.nameEn).toBe('Main menu');
    expect(res.body.menu.nameFr).toBe('Menu principal');
    const p0 = res.body.menu.categories[0].products[0];
    expect(p0.variants[0].nameFr).toBe('Demi');
    expect(p0.modifierGroups[0].nameFr).toBe('Suppléments');
    expect(p0.modifierGroups[0].options[0].nameFr).toBe('Riz');
  });

  it('restaurant update accepts translated fields and invalidates the public cache', async () => {
    const owner = await registerAndLogin(t.http, 'upd@i.com');
    const auth = `Bearer ${owner.accessToken}`;
    const rest = await createRestaurant(t.http, auth.replace('Bearer ', ''), 'تحديث');
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', auth)
      .send({ name: 'M' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'C' }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`).set('Authorization', auth)
      .send({ name: 'P', basePrice: 10 }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`).set('Authorization', auth).expect(201);
    const first = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(first.body.restaurant.nameEn ?? null).toBeNull();
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', auth)
      .send({ nameEn: 'Updated House', descriptionFr: 'Mis à jour' }).expect(200);
    const second = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(second.body.restaurant.nameEn).toBe('Updated House');
    expect(second.body.restaurant.descriptionFr).toBe('Mis à jour');
  });
});
