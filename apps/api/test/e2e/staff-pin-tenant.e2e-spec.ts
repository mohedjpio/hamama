/**
 * Clearing a staff PIN for a user who is not a member of this restaurant must
 * answer 404, not 500.
 *
 * clearPin updated the membership row unconditionally, so an id from another
 * tenant (or any id at all) made Prisma throw "record not found" and the client
 * got a 500 - which also told the caller the id was worth trying.
 */
import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

describe('staff PIN clearing is tenant-scoped (e2e)', () => {
  let t: TestApp;
  let ownerA = '';
  let restA = '';
  let outsiderId = '';

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    const a = await registerAndLogin(t.http, 'pin-owner-a@test.com', 'A');
    ownerA = a.accessToken;
    restA = (await createRestaurant(t.http, ownerA, 'Pin A')).id;

    const b = await registerAndLogin(t.http, 'pin-owner-b@test.com', 'B');
    outsiderId = b.userId;
    await createRestaurant(t.http, b.accessToken, 'Pin B');
  });
  afterAll(async () => { await t.app.close(); });

  it("answers 404 for a user from another restaurant, not 500", async () => {
    const res = await t.http.delete(`/api/v1/restaurants/${restA}/staff/members/${outsiderId}/pin`)
      .set('Authorization', `Bearer ${ownerA}`);
    // eslint-disable-next-line no-console
    console.log('PIN delete, outsider ->', res.status, JSON.stringify(res.body).slice(0, 90));
    expect(res.status).toBe(404);
  });

  it('still clears a real member pin', async () => {
    const member = await registerAndLogin(t.http, 'pin-member@test.com', 'Member');
    await t.prisma.restaurantMember.create({ data: { restaurantId: restA, userId: member.userId, role: 'CASHIER' } });
    await t.prisma.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId: restA, userId: member.userId } },
      data: { pinHash: '$2b$04$abcdefghijklmnopqrstuv' },
    });
    const res = await t.http.delete(`/api/v1/restaurants/${restA}/staff/members/${member.userId}/pin`)
      .set('Authorization', `Bearer ${ownerA}`);
    expect(res.status).toBe(200);
    const row = await t.prisma.restaurantMember.findUniqueOrThrow({
      where: { restaurantId_userId: { restaurantId: restA, userId: member.userId } },
    });
    expect(row.pinHash).toBeNull();
  });
});
