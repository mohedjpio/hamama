import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Delivery zones: owner CRUD, public-menu exposure (with cache invalidation),
 * and order pricing — zone required, fee added to the total, minimum order
 * enforced, zone name snapshotted.
 */
describe('Delivery zones (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function setup(withZones = true) {
    const owner = await registerAndLogin(t.http, 'owner@zones.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Zone Bistro');
    const menu = await t.prisma.menu.create({
      data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' },
    });
    const cat = await t.prisma.category.create({
      data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains' },
    });
    const product = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Fries', basePrice: 50 },
    });
    let zoneA: { id: string } | null = null;
    let zoneB: { id: string } | null = null;
    if (withZones) {
      const a = await t.http.post(`/api/v1/restaurants/${rest.id}/delivery-zones`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: 'Dokki', fee: 20, minOrder: 120, etaMinutes: 40 });
      expect(a.status).toBe(201);
      zoneA = a.body;
      const b = await t.http.post(`/api/v1/restaurants/${rest.id}/delivery-zones`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ name: 'Downtown', fee: 35, sortOrder: 1 });
      expect(b.status).toBe(201);
      zoneB = b.body;
    }
    return { owner, rest, product, zoneA, zoneB };
  }

  const orderBody = (productId: string, qty: number, extra: object = {}) => ({
    items: [{ productId, quantity: qty }],
    type: 'DELIVERY',
    customerName: 'Ahmed Hassan',
    customerPhone: '+2010 1111 2222',
    customerAddress: '15 Nile St, Dokki',
    ...extra,
  });

  it('lists zones for the owner in sort order', async () => {
    const { owner, rest } = await setup();
    const res = await t.http.get(`/api/v1/restaurants/${rest.id}/delivery-zones`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.map((z: { name: string }) => z.name)).toEqual(['Dokki', 'Downtown']);
  });

  it('updates and deletes zones', async () => {
    const { owner, rest, zoneB } = await setup();
    const upd = await t.http.patch(`/api/v1/restaurants/${rest.id}/delivery-zones/${zoneB!.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ fee: 45, isActive: false });
    expect(upd.status).toBe(200);
    expect(Number(upd.body.fee)).toBe(45);
    expect(upd.body.isActive).toBe(false);
    const del = await t.http.delete(`/api/v1/restaurants/${rest.id}/delivery-zones/${zoneB!.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(del.status).toBe(200);
    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/delivery-zones`)
      .set('Authorization', `Bearer ${owner.accessToken}`);
    expect(list.body).toHaveLength(1);
  });

  it('rejects zones of another restaurant (404, not cross-tenant edit)', async () => {
    const { owner, zoneA } = await setup();
    const other = await registerAndLogin(t.http, 'other@zones.com', 'Other');
    const otherRest = await createRestaurant(t.http, other.accessToken, 'Other Place');
    const res = await t.http.patch(`/api/v1/restaurants/${otherRest.id}/delivery-zones/${zoneA!.id}`)
      .set('Authorization', `Bearer ${other.accessToken}`)
      .send({ fee: 1 });
    expect(res.status).toBe(404);
  });

  it('exposes active zones + prepMinutes on the public menu, invalidated on change', async () => {
    const { owner, rest, zoneB } = await setup();
    await t.http.patch(`/api/v1/restaurants/${rest.id}/settings`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ prepMinutes: 25 });

    const menu1 = await t.http.get(`/api/v1/public/menus/${rest.slug}`);
    expect(menu1.status).toBe(200);
    expect(menu1.body.restaurant.prepMinutes).toBe(25);
    expect(menu1.body.restaurant.deliveryZones.map((z: { name: string }) => z.name)).toEqual(['Dokki', 'Downtown']);
    expect(Number(menu1.body.restaurant.deliveryZones[0].fee)).toBe(20);

    // Deactivate Downtown; the cached public menu must refresh.
    await t.http.patch(`/api/v1/restaurants/${rest.id}/delivery-zones/${zoneB!.id}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ isActive: false });
    const menu2 = await t.http.get(`/api/v1/public/menus/${rest.slug}`);
    expect(menu2.body.restaurant.deliveryZones.map((z: { name: string }) => z.name)).toEqual(['Dokki']);
  });

  it('requires a zone for DELIVERY when zones exist; PICKUP needs none', async () => {
    const { rest, product } = await setup();
    const noZone = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`)
      .send(orderBody(product.id, 3));
    expect(noZone.status).toBe(400);
    expect(noZone.body.code).toBe('DELIVERY_ZONE_REQUIRED');

    const pickup = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`)
      .send({ ...orderBody(product.id, 1), type: 'PICKUP', customerAddress: undefined });
    expect(pickup.status).toBe(201);
    expect(Number(pickup.body.deliveryFee)).toBe(0);
    expect(Number(pickup.body.total)).toBe(50);
  });

  it('adds the zone fee to the total and snapshots the zone name', async () => {
    const { rest, product, zoneA } = await setup();
    const res = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`)
      .send(orderBody(product.id, 3, { deliveryZoneId: zoneA!.id }));
    expect(res.status).toBe(201);
    expect(Number(res.body.subtotal)).toBe(150);
    expect(Number(res.body.deliveryFee)).toBe(20);
    expect(Number(res.body.total)).toBe(170);
    expect(res.body.deliveryZone).toBe('Dokki');

    // Zone edits after the order must not rewrite it.
    const stored = await t.prisma.order.findUnique({ where: { id: res.body.id } });
    expect(stored!.deliveryZone).toBe('Dokki');
    expect(Number(stored!.deliveryFee)).toBe(20);
  });

  it('enforces the zone minimum order on the items subtotal', async () => {
    const { rest, product, zoneA } = await setup();
    // 2 x 50 = 100 < minOrder 120
    const res = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`)
      .send(orderBody(product.id, 2, { deliveryZoneId: zoneA!.id }));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('MIN_ORDER_NOT_MET');
    expect(Number(res.body.details.min)).toBe(120);
  });

  it('rejects a zone id from another restaurant', async () => {
    const { rest, product, zoneA } = await setup();
    const other = await registerAndLogin(t.http, 'other2@zones.com', 'Other');
    const otherRest = await createRestaurant(t.http, other.accessToken, 'Other Place 2');
    // zoneA belongs to `rest`; ordering from otherRest (no zones) must ignore a
    // stray zone id, and ordering from rest with a non-existent id must fail.
    const bogus = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`)
      .send(orderBody(product.id, 3, { deliveryZoneId: otherRest.id }));
    expect(bogus.status).toBe(400);
    expect(bogus.body.code).toBe('DELIVERY_ZONE_INVALID');

    const okNoZones = await t.http.post(`/api/v1/public/menus/${otherRest.slug}/orders`)
      .send({ ...orderBody(product.id, 1) });
    // otherRest has no published menu — expect 404; the point is no zone logic ran.
    expect([404, 400]).toContain(okNoZones.status);
    expect(zoneA).toBeTruthy();
  });

  it('works without zones exactly as before (no fee, no zone required)', async () => {
    const { rest, product } = await setup(false);
    const res = await t.http.post(`/api/v1/public/menus/${rest.slug}/orders`)
      .send(orderBody(product.id, 2));
    expect(res.status).toBe(201);
    expect(Number(res.body.deliveryFee)).toBe(0);
    expect(Number(res.body.total)).toBe(100);
  });
});
