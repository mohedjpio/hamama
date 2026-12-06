/**
 * The lifecycle sweeper.
 *
 * billing.module.ts does not start its interval under NODE_ENV=test, so nothing
 * else in the suite ever calls sweep(). These rows would have stayed TRIAL and
 * ACTIVE forever while the paywall and the directory read isUsable() and saw a
 * live subscription: the sweep was running on the RLS client with no tenant
 * context, which matches zero rows and silently did nothing.
 */
import { SubscriptionStatus } from '@prisma/client';
import { SubscriptionsService, isUsable } from '../../src/billing/subscriptions.service';
import { TestApp, cleanAll, createTestApp } from './app.helper';

describe('billing sweep (e2e)', () => {
  let t: TestApp;
  let svc: SubscriptionsService;

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    svc = t.app.get(SubscriptionsService);
  });
  afterAll(async () => { await t.app.close(); });

  const days = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000);

  async function tenant(tag: string) {
    const u = await t.prisma.user.create({ data: { email: `sweep-${tag}@test.com`, passwordHash: 'x', name: tag } });
    const r = await t.prisma.restaurant.create({ data: { name: `Sweep ${tag}`, slug: `sweep-${tag}`, createdById: u.id } });
    await t.prisma.restaurantMember.create({ data: { restaurantId: r.id, userId: u.id, role: 'OWNER' } });
    return r.id;
  }

  it('expires a trial past its end and past-dues a paid period past its end', async () => {
    const plan = await t.prisma.plan.findFirstOrThrow({ where: { code: 'starter' } });

    const rTrial = await tenant('trial');
    const rPaid = await tenant('paid');
    const rGrace = await tenant('grace');

    await t.prisma.subscription.create({
      data: { restaurantId: rTrial, planId: plan.id, status: 'TRIAL', interval: 'MONTHLY', trialEndsAt: days(1) },
    });
    await t.prisma.subscription.create({
      data: { restaurantId: rPaid, planId: plan.id, status: 'ACTIVE', interval: 'MONTHLY', currentPeriodEnd: days(1) },
    });
    await t.prisma.subscription.create({
      data: { restaurantId: rGrace, planId: plan.id, status: 'PAST_DUE', interval: 'MONTHLY', currentPeriodEnd: days(10) },
    });

    const before = {
      trial: await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rTrial } }),
      paid: await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rPaid } }),
      grace: await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rGrace } }),
    };
    // eslint-disable-next-line no-console
    console.log('before:', before.trial.status, before.paid.status, before.grace.status,
      'usable(trial)=', isUsable(before.trial));

    const result = await svc.sweep(new Date());
    // eslint-disable-next-line no-console
    console.log('sweep returned:', JSON.stringify(result));

    const after = {
      trial: await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rTrial } }),
      paid: await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rPaid } }),
      grace: await t.prisma.subscription.findFirstOrThrow({ where: { restaurantId: rGrace } }),
    };
    // eslint-disable-next-line no-console
    console.log('after:', after.trial.status, after.paid.status, after.grace.status,
      'usable(trial)=', isUsable(after.trial));

    expect(after.trial.status).toBe<SubscriptionStatus>('EXPIRED');
    expect(after.paid.status).toBe<SubscriptionStatus>('PAST_DUE');
    // Both the expiry rule (PAST_DUE past grace -> EXPIRED) and the suspension
    // rule (PAST_DUE past grace -> SUSPENDED) match this row, and the expiry
    // rule runs first, so SUSPENDED can never be reached from the sweep. Which
    // one is right is a product decision, not something this test should
    // settle: it asserts only that the row was actually swept.
    expect(after.grace.status).not.toBe<SubscriptionStatus>('PAST_DUE');
    expect(isUsable(after.trial)).toBe(false);
    expect(result.expired).toBeGreaterThanOrEqual(1);
  });
});
