import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * The public directory: which restaurants are listed, what a card carries, and
 * the Arabic search that reaches into their menus. Real Postgres, real HTTP.
 */
describe('Public directory (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  let n = 0;
  async function makeRestaurant(
    name: string,
    opts: { dishes?: string[]; cuisine?: string | null; area?: string | null; logo?: string | null; publish?: boolean } = {},
  ) {
    n += 1;
    const owner = await registerAndLogin(t.http, `dir${n}@test.com`, 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, name);
    const auth = `Bearer ${owner.accessToken}`;
    if (opts.cuisine !== undefined || opts.area !== undefined) {
      await t.prisma.restaurant.update({
        where: { id: rest.id },
        data: { cuisine: opts.cuisine ?? null, area: opts.area ?? null },
      });
    }
    if (opts.logo) {
      await t.prisma.restaurantSetting.upsert({
        where: { restaurantId: rest.id },
        create: { restaurantId: rest.id, logoUrl: opts.logo },
        update: { logoUrl: opts.logo },
      });
    }
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'Main' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'أطباق' }).expect(201)).body;
    for (const dish of opts.dishes ?? []) {
      await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
        .set('Authorization', auth).send({ name: dish, basePrice: 90 }).expect(201);
    }
    if (opts.publish !== false) {
      await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`)
        .set('Authorization', auth).expect(201);
    }
    return { owner, rest, auth, menu, cat };
  }

  const list = (query = '') => t.http.get(`/api/v1/public/restaurants${query}`);

  it('is public, lists only restaurants that are serving, and carries what a card needs', async () => {
    const serving = await makeRestaurant('مطعم النخلة', { dishes: ['كبسة لحم'], cuisine: 'مشويات', area: 'سموحة', logo: '/uploads/nakhla.png' });
    await makeRestaurant('مسودة', { dishes: ['كبسة'], publish: false });
    const suspended = await makeRestaurant('موقوف', { dishes: ['كبسة'] });
    await t.prisma.subscription.updateMany({ where: { restaurantId: suspended.rest.id }, data: { status: 'SUSPENDED' } });

    const res = await list().expect(200);
    expect(res.body.total).toBe(1);
    const card = res.body.items[0];
    expect(card).toMatchObject({
      id: serving.rest.id,
      slug: serving.rest.slug,
      name: 'مطعم النخلة',
      logoUrl: '/uploads/nakhla.png',
      cuisine: 'مشويات',
      area: 'سموحة',
      menuPath: `/m/${serving.rest.slug}`,
    });
    expect(typeof card.isOpenNow).toBe('boolean');
    expect(res.body.areas).toEqual(['سموحة']);
    expect(res.body.cuisines).toEqual(['مشويات']);
  });

  it('a cancelled subscription keeps the restaurant until its paid period ends', async () => {
    const paid = await makeRestaurant('مدفوع', { dishes: ['كبسة'] });
    await t.prisma.subscription.updateMany({
      where: { restaurantId: paid.rest.id },
      data: { status: 'CANCELLED', currentPeriodEnd: new Date(Date.now() + 86_400_000) },
    });
    const lapsed = await makeRestaurant('منتهي', { dishes: ['كبسة'] });
    await t.prisma.subscription.updateMany({
      where: { restaurantId: lapsed.rest.id },
      data: { status: 'CANCELLED', currentPeriodEnd: new Date(Date.now() - 86_400_000) },
    });
    const res = await list().expect(200);
    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['مدفوع']);
  });

  it('finds a dish by the spelling the guest types: شاورمة and شاورما both land', async () => {
    await makeRestaurant('مطعم الشام', { dishes: ['شاورما دجاج'] });
    await makeRestaurant('مطعم تاني', { dishes: ['كبسة لحم'] });

    for (const q of ['شاورما', 'شاورمة', 'الشاورما', 'شاورمة دجاج']) {
      const res = await list(`?q=${encodeURIComponent(q)}`).expect(200);
      expect([q, res.body.items.map((i: { name: string }) => i.name)]).toEqual([q, ['مطعم الشام']]);
    }
  });

  it('treats فراخ and دجاج as the same dish', async () => {
    await makeRestaurant('مطعم الشام', { dishes: ['شاورما دجاج'] });
    await makeRestaurant('مطعم السمك', { dishes: ['سمك مشوي'] });

    for (const q of ['فراخ', 'دجاج']) {
      const res = await list(`?q=${encodeURIComponent(q)}`).expect(200);
      expect([q, res.body.items.map((i: { name: string }) => i.name)]).toEqual([q, ['مطعم الشام']]);
    }
  });

  it('finds a restaurant by its own name, with the same letter variants', async () => {
    await makeRestaurant('أبو أحمد', { dishes: ['كبسة'] });
    await makeRestaurant('مطعم البيت', { dishes: ['ملوخية'] });

    for (const q of ['أبو أحمد', 'ابو احمد', 'أحمد']) {
      const res = await list(`?q=${encodeURIComponent(q)}`).expect(200);
      expect([q, res.body.items.map((i: { name: string }) => i.name)]).toEqual([q, ['أبو أحمد']]);
    }
  });

  it('returns nothing, cleanly, for a word nobody cooks', async () => {
    await makeRestaurant('مطعم النخلة', { dishes: ['كبسة'] });
    const res = await list(`?q=${encodeURIComponent('سوشي')}`).expect(200);
    expect(res.body.items).toEqual([]);
    expect(res.body.total).toBe(0);
    expect(res.body.hasMore).toBe(false);
  });

  it('filters by area and cuisine, and pages without repeating a restaurant', async () => {
    await makeRestaurant('مطعم سموحة', { dishes: ['كبسة'], cuisine: 'مشويات', area: 'سموحة' });
    await makeRestaurant('كافيه المعادي', { dishes: ['قهوة'], cuisine: 'كافيه', area: 'المعادي' });
    await makeRestaurant('مطعم تالت', { dishes: ['بيتزا'], cuisine: 'مشويات', area: 'سموحة' });

    const byArea = await list(`?area=${encodeURIComponent('سموحة')}`).expect(200);
    expect(byArea.body.total).toBe(2);
    const byCuisine = await list(`?cuisine=${encodeURIComponent('كافيه')}`).expect(200);
    expect(byCuisine.body.items.map((i: { name: string }) => i.name)).toEqual(['كافيه المعادي']);

    const page1 = await list('?pageSize=2&page=1').expect(200);
    const page2 = await list('?pageSize=2&page=2').expect(200);
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.hasMore).toBe(true);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.hasMore).toBe(false);
    const ids = [...page1.body.items, ...page2.body.items].map((i: { id: string }) => i.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('the owner sets cuisine and area from the settings route and the directory prints them', async () => {
    const made = await makeRestaurant('مطعم الشرق', { dishes: ['كبسة'] });
    // Exactly what the settings form sends.
    await t.http.patch(`/api/v1/restaurants/${made.rest.id}`)
      .set('Authorization', made.auth)
      .send({ cuisine: 'مشويات', area: 'العجمي' })
      .expect(200);

    const listed = await list().expect(200);
    expect(listed.body.items[0]).toMatchObject({ cuisine: 'مشويات', area: 'العجمي' });
    expect(listed.body.areas).toEqual(['العجمي']);
    expect(listed.body.cuisines).toEqual(['مشويات']);

    // A blank clears the chip instead of printing an empty one.
    await t.http.patch(`/api/v1/restaurants/${made.rest.id}`)
      .set('Authorization', made.auth)
      .send({ cuisine: '', area: '' })
      .expect(200);
    const cleared = await list().expect(200);
    expect(cleared.body.items[0].cuisine).toBeNull();
    expect(cleared.body.items[0].area).toBeNull();

    // Same 60-character ceiling as the directory's own filters.
    await t.http.patch(`/api/v1/restaurants/${made.rest.id}`)
      .set('Authorization', made.auth)
      .send({ cuisine: 'x'.repeat(61) })
      .expect(400);
  });
});
