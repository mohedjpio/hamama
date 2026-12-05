import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The restaurant's timezone is an integer offset in minutes that the owner
 * sets. Every day window is cut at that number, and a shift keeps the offset
 * it opened under so a closed shift's figures never move.
 */
describe('Timezone offset (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  let n = 7000;
  const order = (restId: string, data: Record<string, unknown>) =>
    t.prisma.order.create({
      data: {
        restaurantId: restId, orderNumber: n++, customerName: 'Guest', customerPhone: '01000000000',
        status: 'COMPLETED', type: 'PICKUP', paymentMethod: 'CASH', ...data,
      } as never,
    });

  it('stores the owner number and refuses one that is not a real offset', async () => {
    const owner = await registerAndLogin(t.http, 'owner@tz.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Offset Bistro');
    await upgradeToPro(t.prisma, rest.id);

    // A new restaurant starts at Cairo's offset.
    const fresh = await t.http.get(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(fresh.body.timezoneOffsetMinutes).toBe(120);
    expect(fresh.body.timezone).toBeUndefined();

    const saved = await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).send({ timezoneOffsetMinutes: 180 }).expect(200);
    expect(saved.body.timezoneOffsetMinutes).toBe(180);

    // Half-hour offsets are real; beyond +14:00 and below -12:00 are not.
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).send({ timezoneOffsetMinutes: 330 }).expect(200);
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).send({ timezoneOffsetMinutes: 9000 }).expect(400);
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).send({ timezoneOffsetMinutes: -800 }).expect(400);
    // A zone name is no longer a field at all.
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).send({ timezone: 'Africa/Cairo' }).expect(400);
  });

  it('cuts the day window at the stored offset, not at UTC', async () => {
    const owner = await registerAndLogin(t.http, 'owner2@tz.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Day Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const auth = { Authorization: bearer(owner) };
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set(auth).send({ timezoneOffsetMinutes: 180 }).expect(200);

    // 21:30Z is 00:30 the next day at +3 and 23:30 the same day at +2.
    const collectedAt = new Date('2026-12-01T21:30:00.000Z');
    await order(rest.id, { currency: 'EGP', subtotal: 100, total: 100, collectedMethod: 'CASH', collectedAt });

    const atPlus3 = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected?date=2026-12-02`)
      .set(auth).expect(200);
    expect(atPlus3.body.totalCollected).toBe(100);
    expect(atPlus3.body.timezoneOffsetMinutes).toBe(180);
    const atPlus3Previous = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected?date=2026-12-01`)
      .set(auth).expect(200);
    expect(atPlus3Previous.body.totalCollected).toBe(0);

    // The same instant at +2 belongs to Dec 1, and the report says so.
    await t.http.patch(`/api/v1/restaurants/${rest.id}`).set(auth).send({ timezoneOffsetMinutes: 120 }).expect(200);
    const atPlus2 = await t.http.get(`/api/v1/restaurants/${rest.id}/reports/collected?date=2026-12-01`)
      .set(auth).expect(200);
    expect(atPlus2.body.totalCollected).toBe(100);
    expect(atPlus2.body.timezoneOffsetMinutes).toBe(120);
  });

  it('a shift keeps the offset it opened under after the restaurant moves', async () => {
    const owner = await registerAndLogin(t.http, 'owner3@tz.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Shift Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await (async () => {
      const u = await registerAndLogin(t.http, 'cash@tz.com', 'Cash');
      await t.prisma.restaurantMember.create({ data: { restaurantId: rest.id, userId: u.userId, role: 'CASHIER', pinHash: 'x' } });
      return u;
    })();

    // 22:30Z on Dec 1 is already Dec 2 at +2.
    const opened = await t.prisma.shift.create({
      data: {
        restaurantId: rest.id, userId: cashier.userId, deviceId: 'till-1', status: 'OPEN',
        currency: 'EGP', timezoneOffsetMinutes: 120, openedAt: new Date('2026-12-01T22:30:00.000Z'),
      },
    });
    await t.http.patch(`/api/v1/restaurants/${rest.id}`)
      .set('Authorization', bearer(owner)).send({ timezoneOffsetMinutes: 240 }).expect(200);

    const after = await t.prisma.shift.findUniqueOrThrow({ where: { id: opened.id } });
    // The open shift carries the offset it was opened at; the restaurant moved.
    expect(after.timezoneOffsetMinutes).toBe(120);
    const restaurant = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } });
    expect(restaurant.timezoneOffsetMinutes).toBe(240);

    // The shift log reads the day off the snapshot, not off the restaurant.
    const log = await t.http.get(`/api/v1/restaurants/${rest.id}/shifts`)
      .set('Authorization', bearer(owner)).expect(200);
    const listed = (log.body.shifts ?? log.body).find((x: { id: string }) => x.id === opened.id);
    expect(listed).toMatchObject({ day: '2026-12-02', timezoneOffsetMinutes: 120 });
  });
});
