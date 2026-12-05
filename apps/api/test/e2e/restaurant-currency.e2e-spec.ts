import { money } from '../../src/printing/receipt';
import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The currency is the restaurant's own: the owner sets it, every shift report
 * comes back in it, and the printed receipt prints ج.م only for EGP. A manager
 * runs the floor and cannot change it; a cashier cannot even reach the route.
 */
describe('Restaurant currency (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Shift Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const setPin = (userId: string, pin: string) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${userId}/pin`)
        .set('Authorization', bearer(owner)).send({ pin }).expect(200);
    await setPin(cashier.userId, '1234');
    return { owner, rest, cashier, manager };
  }

  /** Opens a shift on the till, rings up one cash order, closes it, returns the close body. */
  async function closedShiftWithOneOrder(restId: string, who: { accessToken: string }) {
    const shift = (await t.http.post(`/api/v1/restaurants/${restId}/shifts/open`).set('Authorization', bearer(who))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201)).body;
    const menu = await t.prisma.menu.create({ data: { restaurantId: restId, name: 'Main', status: 'PUBLISHED' } as never });
    const cat = await t.prisma.category.create({ data: { restaurantId: restId, menuId: menu.id, name: 'Mains', isActive: true } as never });
    const product = await t.prisma.product.create({
      data: { restaurantId: restId, categoryId: cat.id, name: 'Kebab', basePrice: 50, isAvailable: true } as never,
    });
    const order = (await t.http.post(`/api/v1/restaurants/${restId}/orders`).set('Authorization', bearer(who)).send({
      deviceId: 'till-a', type: 'PICKUP', customerName: 'Walk in', customerPhone: '01099887766',
      items: [{ productId: product.id, quantity: 2 }],
    }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${restId}/orders/${order.id}/collect`).set('Authorization', bearer(who))
      .send({ collectedMethod: 'CASH' }).expect(201);
    return (await t.http.post(`/api/v1/restaurants/${restId}/shifts/${shift.id}/close`).set('Authorization', bearer(who))
      .send({ countedCash: 100 }).expect(201)).body;
  }

  it('1. the owner sets it, and the shift reports come back in it', async () => {
    const { rest, owner, cashier } = await setup();
    const set = await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner))
      .send({ currency: 'SAR' }).expect(200);
    expect(set.body.currency).toBe('SAR');
    expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } })).currency).toBe('SAR');

    const closed = await closedShiftWithOneOrder(rest.id, cashier);
    const [income, items, drawer] = closed.reports;
    expect(income.currency).toBe('SAR');
    expect(items.currency).toBe('SAR');
    expect(drawer.currency).toBe('SAR');
    expect(income.collected).toBe(100);

    // The printed receipt: the Arabic pound sign belongs to EGP alone.
    expect(money(50, 'SAR')).toBe('50 SAR');
    expect(money(50, 'EGP')).toBe('50 ج.م');
  });

  it('2. a manager is refused, a cashier cannot reach the route, and a code that is not on the list is refused', async () => {
    const { rest, owner, cashier, manager } = await setup();
    const patch = (who: { accessToken: string }, body: Record<string, unknown>) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(who)).send(body);

    const byManager = await patch(manager, { currency: 'AED' }).expect(403);
    expect(byManager.body.code).toBe('FORBIDDEN_ROLE');
    const byCashier = await patch(cashier, { currency: 'AED' }).expect(403);
    expect(byCashier.body.code).toBe('FORBIDDEN_ROLE');
    const bad = await patch(owner, { currency: 'XYZ' }).expect(400);
    expect(bad.body.code).toBe('BAD_REQUEST');
    // Nothing landed: the restaurant is still on the default.
    expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } })).currency).toBe('EGP');
    // A manager may still edit the fields that are his: the profile.
    await patch(manager, { name: 'Shift Bistro Two' }).expect(200);
  });

  it('4. money already taken in EGP stays EGP: the switch is refused and nothing on record moves', async () => {
    const { rest, owner, cashier, manager } = await setup();
    // A day of trading in EGP: one cash order for 100, a closed shift.
    const closed = await closedShiftWithOneOrder(rest.id, cashier);
    expect(closed.reports[0].currency).toBe('EGP');
    const shiftId = closed.id as string;
    const [order] = await t.prisma.order.findMany({ where: { restaurantId: rest.id } });

    // The owner tries to switch the restaurant to SAR afterwards.
    const refused = await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner))
      .send({ currency: 'SAR' }).expect(409);
    expect(refused.body.code).toBe('CURRENCY_LOCKED');

    // Nothing moved: not the restaurant, not the order, not the shift's reports.
    expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } })).currency).toBe('EGP');
    const after = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(after.currency).toBe('EGP');
    expect(Number(after.total)).toBe(100);
    const reports = (await t.http.get(`/api/v1/restaurants/${rest.id}/shifts/${shiftId}/reports`)
      .set('Authorization', bearer(manager)).expect(200)).body;
    const list = Array.isArray(reports) ? reports : reports.reports;
    expect(list.map((r: { currency: string }) => r.currency)).toEqual(['EGP', 'EGP', 'EGP']);
    expect(list[0].collected).toBe(100);
    // The receipt is printed from the order's own currency, so a reprint today
    // still says ج.م: 100 EGP never reads as 100 SAR.
    expect(money(100, after.currency)).toBe('100 ج.م');

    // A restaurant with nothing on record is still free to choose (the guard is
    // about history, not about the field).
    const fresh = await createRestaurant(t.http, owner.accessToken, 'Fresh Bistro');
    await t.http.patch(`/api/v1/restaurants/${fresh.id}`).set('Authorization', bearer(owner))
      .send({ currency: 'SAR' }).expect(200);
  });

  it('3. a restaurant that never set a currency keeps EGP, reports included', async () => {
    const { rest, cashier } = await setup();
    expect((await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } })).currency).toBe('EGP');
    const closed = await closedShiftWithOneOrder(rest.id, cashier);
    expect(closed.reports.map((r: { currency: string }) => r.currency)).toEqual(['EGP', 'EGP', 'EGP']);
  });
});
