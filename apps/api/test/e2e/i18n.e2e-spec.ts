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
});
