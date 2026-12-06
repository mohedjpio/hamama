/**
 * The lifecycle sweeper, and the whole status ladder it drives.
 *
 * billing.module.ts does not start its interval under NODE_ENV=test, so nothing
 * else in the suite ever calls sweep(). It ran on the RLS client with no tenant
 * context, which matches zero rows: trials and paid periods never expired,
 * isUsable() never flipped, the paywall never engaged and the directory never
 * dropped a lapsed restaurant.
 *
 * The ladder, one step per row, no overlaps:
 *   ACTIVE    past period end         -> PAST_DUE   (usable, recoverable)
 *   PAST_DUE  past period end + grace -> SUSPENDED  (not usable, recoverable)
 *   a payment                         -> ACTIVE
 *   TRIAL     past trial end          -> EXPIRED
 *   CANCELLED past period end         -> EXPIRED
 */
import { SubscriptionStatus } from '@prisma/client';
import { SubscriptionsService, isUsable } from '../../src/billing/subscriptions.service';
import { AdminService } from '../../src/admin/admin.service';
import { TestApp, cleanAll, createTestApp } from './app.helper';

describe('billing sweep: the status ladder (e2e)', () => {
  let t: TestApp;
  let svc: SubscriptionsService;

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    svc = t.app.get(SubscriptionsService);
  });
  afterAll(async () => { await t.app.close(); });

  const days = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000);
  const inDays = (n: number) => new Date(Date.now() + n * 24 * 3600 * 1000);

  async function tenant(tag: string) {
    const u = await t.prisma.user.create({ data: { email: `ladder-${tag}@test.com`, passwordHash: 'x', name: tag } });
    const r = await t.prisma.restaurant.create({ data: { name: `Ladder ${tag}`, slug: `ladder-${tag}`, createdById: u.id } });
    await t.prisma.restaurantMember.create({ data: { restaurantId: r.id, userId: u.id, role: 'OWNER' } });
    return r.id;
  }

  async function sub(restaurantId: string, data: Record<string, unknown>) {
    const plan = await t.prisma.plan.findFirstOrThrow({ where: { code: 'starter' } });
    return t.prisma.subscription.create({ data: { restaurantId, planId: plan.id, interval: 'MONTHLY', ...data } as never });
  }

  const statusOf = async (restaurantId: string) =>
    (await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId }, orderBy: { createdAt: 'desc' } })).status;

  it('walks ACTIVE -> PAST_DUE -> SUSPENDED -> ACTIVE, and TRIAL / CANCELLED -> EXPIRED', async () => {
    const rActive = await tenant('active');
    const rGrace = await tenant('grace');
    const rTrial = await tenant('trial');
    const rCancel = await tenant('cancel');
    const rHealthy = await tenant('healthy');

    await sub(rActive, { status: 'ACTIVE', currentPeriodEnd: days(1) });
    await sub(rGrace, { status: 'PAST_DUE', currentPeriodEnd: days(10) });
    await sub(rTrial, { status: 'TRIAL', trialEndsAt: days(1) });
    await sub(rCancel, { status: 'CANCELLED', currentPeriodEnd: days(1) });
    await sub(rHealthy, { status: 'ACTIVE', currentPeriodEnd: inDays(10) });

    // --- step 1: one sweep
    const first = await svc.sweep(new Date());
    // eslint-disable-next-line no-console
    console.log('sweep #1:', JSON.stringify(first), '->',
      await statusOf(rActive), await statusOf(rGrace), await statusOf(rTrial), await statusOf(rCancel), await statusOf(rHealthy));

    expect(await statusOf(rActive)).toBe<SubscriptionStatus>('PAST_DUE');
    expect(await statusOf(rGrace)).toBe<SubscriptionStatus>('SUSPENDED');
    expect(await statusOf(rTrial)).toBe<SubscriptionStatus>('EXPIRED');
    expect(await statusOf(rCancel)).toBe<SubscriptionStatus>('EXPIRED');
    expect(await statusOf(rHealthy)).toBe<SubscriptionStatus>('ACTIVE'); // untouched

    // usability follows the ladder
    const subActive = await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rActive } });
    const subGrace = await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rGrace } });
    expect(isUsable(subActive)).toBe(true); // past due is still usable
    expect(isUsable(subGrace)).toBe(false); // suspended is not

    // --- step 2: a payment restores the suspended one
    await t.prisma.subscription.updateMany({
      where: { restaurantId: rGrace },
      data: { status: 'ACTIVE', currentPeriodEnd: inDays(30) },
    });
    const second = await svc.sweep(new Date());
    // eslint-disable-next-line no-console
    console.log('sweep #2:', JSON.stringify(second), '-> suspended-after-payment =', await statusOf(rGrace));
    expect(await statusOf(rGrace)).toBe<SubscriptionStatus>('ACTIVE');
    const restored = await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rGrace } });
    expect(isUsable(restored)).toBe(true);

    // --- step 3: the sweep is idempotent on a settled ladder
    const third = await svc.sweep(new Date());
    // eslint-disable-next-line no-console
    console.log('sweep #3:', JSON.stringify(third));
    expect(third.expired).toBe(0);
    expect(third.suspended).toBe(0);
    expect(third.pastDue).toBe(0);
  });

  it('unsuspend lands a lapsed paid subscription on PAST_DUE, not EXPIRED', async () => {
    const r = await tenant('unsuspend');
    await sub(r, { status: 'SUSPENDED', currentPeriodEnd: days(10) });
    const admin = t.app.get(AdminService);
    const result = await admin.unsuspendRestaurant(r, (await t.prisma.user.findFirstOrThrow({ where: { email: 'ladder-unsuspend@test.com' } })).id);
    // eslint-disable-next-line no-console
    console.log('unsuspend ->', result.status);
    expect(result.status).toBe<SubscriptionStatus>('PAST_DUE');
  });
});
