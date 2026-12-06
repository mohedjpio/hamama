/**
 * The restaurant's order edit password hash must never leave the API.
 *
 * Prisma returns every scalar on a full-row read, and listMine/getById/update
 * return the Restaurant row whole, so the hash was in the JSON for every role
 * that can read the record - including a cashier, who can then crack it offline.
 * It gates order edits, cancellations and discounts.
 */
import { RestaurantRole } from '@prisma/client';
import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

describe('no response carries a secret hash (e2e)', () => {
  let t: TestApp;
  let restId = '';
  let owner = '';
  const staff: Record<string, string> = {};

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    const o = await registerAndLogin(t.http, 'hash-owner@test.com', 'Owner');
    owner = o.accessToken;
    restId = (await createRestaurant(t.http, owner, 'Hash Place')).id;
    staff.MANAGER = (await addStaff(t, restId, 'MANAGER', 'hash-manager@test.com')).accessToken;
    staff.CASHIER = (await addStaff(t, restId, 'CASHIER', 'hash-cashier@test.com')).accessToken;
    staff.KITCHEN = (await addStaff(t, restId, 'KITCHEN', 'hash-kitchen@test.com')).accessToken;
    staff.COURIER = (await addStaff(t, restId, 'COURIER', 'hash-courier@test.com')).accessToken;
    // a real hash, so its absence means something
    await t.prisma.restaurant.update({ where: { id: restId }, data: { editPasswordHash: '$2b$04$abcdefghijklmnopqrstuv' } });
  });
  afterAll(async () => { await t.app.close(); });

  const roles = () => Object.entries({ OWNER: owner, ...staff }) as [string, string][];

  it('the hash is set, and the owner route still reports it is set', async () => {
    const res = await t.http.get(`/api/v1/restaurants/${restId}/order-edit-password`).set('Authorization', `Bearer ${owner}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isSet: true });
  });

  it('no role gets editPasswordHash from /restaurants', async () => {
    for (const [role, token] of roles()) {
      const res = await t.http.get('/api/v1/restaurants').set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      // eslint-disable-next-line no-console
      console.log(`${role} GET /restaurants ->`, JSON.stringify(res.body).slice(0, 120));
      expect(JSON.stringify(res.body)).not.toContain('editPasswordHash');
    }
  });

  it('no role gets editPasswordHash from /restaurants/:id', async () => {
    for (const [role, token] of roles()) {
      const res = await t.http.get(`/api/v1/restaurants/${restId}`).set('Authorization', `Bearer ${token}`);
      if (res.status === 403) continue; // the courier cannot read the record at all
      expect(res.status).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain('editPasswordHash');
    }
  });

  it('no role gets editPasswordHash back from an update', async () => {
    const res = await t.http
      .patch(`/api/v1/restaurants/${restId}`)
      .set('Authorization', `Bearer ${owner}`)
      .send({ name: 'Hash Place Two' });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('editPasswordHash');
  });

  it('the staff list does not carry a pin hash either', async () => {
    const res = await t.http.get(`/api/v1/restaurants/${restId}/staff`).set('Authorization', `Bearer ${owner}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('pinHash');
  });
});
