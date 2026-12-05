import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The pin: the owner (or a manager) drops the restaurant's coordinates, and the
 * server answers with the timezone that point falls in as a suggestion. The
 * suggestion never becomes the stored value by itself.
 */
describe('Restaurant location pin (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Pin Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    return { owner, rest, cashier, manager };
  }

  it('1. the point is stored, and a coordinate gets the zone it falls in', async () => {
    const { rest, owner } = await setup();
    const saved = await t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(owner))
      .send({ latitude: 30.0444, longitude: 31.2357, timezoneSource: 'pin' }).expect(200);
    expect(Number(saved.body.latitude)).toBeCloseTo(30.0444, 4);
    expect(Number(saved.body.longitude)).toBeCloseTo(31.2357, 4);
    expect(saved.body.timezoneSource).toBe('pin');
    const row = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } });
    expect(Number(row.latitude)).toBeCloseTo(30.0444, 4);
    expect(row.timezoneSource).toBe('pin');
    // The pin does not change the stored zone on its own: it is a suggestion.
    expect(row.timezoneOffsetMinutes).toBe(120);

    const suggestion = await t.http
      .get(`/api/v1/restaurants/${rest.id}/timezone-suggestion?lat=30.0444&lng=31.2357`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(suggestion.body.zone).toBe('Africa/Cairo');
    // Cairo is +2 in December and +3 in summer; either is a correct answer today,
    // and the label must agree with the number.
    expect([120, 180]).toContain(suggestion.body.offsetMinutes);
    expect(suggestion.body.gmtLabel).toBe(suggestion.body.offsetMinutes === 120 ? 'GMT+2' : 'GMT+3');
  });

  it('2. a manager may set the point, a cashier may not, and nonsense coordinates are refused', async () => {
    const { rest, owner, cashier, manager } = await setup();
    const patch = (who: { accessToken: string }, body: Record<string, unknown>) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}`).set('Authorization', bearer(who)).send(body);

    await patch(manager, { latitude: 24.7136, longitude: 46.6753, timezoneSource: 'pin' }).expect(200);
    await patch(cashier, { latitude: 1, longitude: 1 }).expect(403);
    await patch(owner, { latitude: 200, longitude: 31 }).expect(400);
    await patch(owner, { latitude: 30, longitude: -400 }).expect(400);
    await patch(owner, { latitude: 30, longitude: 31, timezoneSource: 'guessed' }).expect(400);
    const row = await t.prisma.restaurant.findUniqueOrThrow({ where: { id: rest.id } });
    expect(Number(row.latitude)).toBeCloseTo(24.7136, 4);

    // The suggestion endpoint is manager and up, and refuses a coordinate that is not a number.
    await t.http.get(`/api/v1/restaurants/${rest.id}/timezone-suggestion?lat=30&lng=31`)
      .set('Authorization', bearer(cashier)).expect(403);
    await t.http.get(`/api/v1/restaurants/${rest.id}/timezone-suggestion?lat=abc&lng=31`)
      .set('Authorization', bearer(owner)).expect(400);
  });
});
