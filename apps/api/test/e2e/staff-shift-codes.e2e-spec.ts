import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The manager's view of shift codes: names and whether a code is set, and
 * nothing else. The full staff list (emails, invites, removal) stays with the owner.
 */
describe('Manager shift codes (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Codes Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash-secret@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr-secret@shop.com');
    return { owner, rest, cashier, manager };
  }
  const codes = (id: string, who: { accessToken: string }) =>
    t.http.get(`/api/v1/restaurants/${id}/staff/shift-codes`).set('Authorization', bearer(who));

  it('1. a manager sees the people who open shifts, with name and code state only', async () => {
    const { rest, cashier, manager } = await setup();
    const res = await codes(rest.id, manager).expect(200);
    const rows = res.body.members as { userId: string; name: string; role: string; hasPin: boolean }[];
    expect(rows.map((r) => r.role).sort()).toEqual(['CASHIER', 'MANAGER', 'OWNER']);
    expect(rows.find((r) => r.userId === cashier.userId)).toMatchObject({ name: 'CASHIER', hasPin: false });
    // no email, no invites, no timestamps: only what a code needs
    const body = JSON.stringify(res.body);
    expect(body).not.toContain('@shop.com');
    expect(body).not.toContain('invite');
    expect(body).not.toContain('createdAt');
  });

  it('2. a manager sets the cashier code and the row shows it as set', async () => {
    const { rest, cashier, manager } = await setup();
    await t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${cashier.userId}/pin`)
      .set('Authorization', bearer(manager)).send({ pin: '4321' }).expect(200);
    const res = await codes(rest.id, manager).expect(200);
    const row = (res.body.members as { userId: string; hasPin: boolean }[]).find((r) => r.userId === cashier.userId);
    expect(row?.hasPin).toBe(true);
    // and the code the manager set is the one that opens a shift
    const opened = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ deviceId: 'till-m', name: 'Cashier', phone: '01000000000', pin: '4321' }).expect(201);
    expect(opened.body.status).toBe('OPEN');
  });

  it('3. a cashier may not read the list, and the full staff list is still owner-only', async () => {
    const { rest, cashier, manager } = await setup();
    await codes(rest.id, cashier).expect(403);
    await t.http.get(`/api/v1/restaurants/${rest.id}/staff`).set('Authorization', bearer(manager)).expect(403);
    await t.http.get(`/api/v1/restaurants/${rest.id}/staff`).set('Authorization', bearer(cashier)).expect(403);
  });
});
