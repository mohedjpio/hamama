import { Injectable } from '@nestjs/common';
import { Plan, Subscription, SubscriptionStatus } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';

export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 3;

const USABLE: SubscriptionStatus[] = ['TRIAL', 'ACTIVE', 'PAST_DUE'];

/**
 * Usable now: trial/active/past-due, or CANCELLED while the paid period has
 * not ended (cancel stops renewal, it does not take away what was paid for).
 */
export function isUsable(sub: { status: SubscriptionStatus; currentPeriodEnd: Date | null }, now = new Date()): boolean {
  if (USABLE.includes(sub.status)) return true;
  return sub.status === 'CANCELLED' && !!sub.currentPeriodEnd && sub.currentPeriodEnd > now;
}

@Injectable()
export class SubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
  ) {}

  /** Every new restaurant starts on a 14-day trial of the starter plan. */
  async startTrial(restaurantId: string): Promise<Subscription> {
    const starter = await this.prisma.client.plan.findUnique({ where: { code: 'starter' } });
    if (!starter) return undefined as unknown as Subscription; // plans not seeded yet
    return this.prisma.client.subscription.create({
      data: {
        restaurantId,
        planId: starter.id,
        status: 'TRIAL',
        interval: 'MONTHLY',
        trialEndsAt: new Date(Date.now() + TRIAL_DAYS * 24 * 3600 * 1000),
      },
    });
  }

  async current(restaurantId: string) {
    return this.prisma.client.subscription.findFirst({
      where: { restaurantId },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** The plan whose limits apply right now, or null when unusable. */
  async effectivePlan(restaurantId: string): Promise<{ subscription: Subscription; plan: Plan } | null> {
    const sub = await this.current(restaurantId);
    if (!sub || !isUsable(sub)) return null;
    return { subscription: sub, plan: (sub as Subscription & { plan: Plan }).plan };
  }

  async assertWithinLimit(restaurantId: string, kind: 'products' | 'menus' | 'teamMembers'): Promise<void> {
    const effective = await this.effectivePlan(restaurantId);
    if (!effective) {
      throw errors.forbiddenSubscription('SUBSCRIPTION_REQUIRED',
        'An active or trialing subscription is required for this action');
    }
    const { plan } = effective;
    const limit =
      kind === 'products' ? plan.maxProducts :
      kind === 'menus' ? plan.maxMenus :
      plan.maxTeamMembers;
    if (limit === null || limit === undefined) return;

    const count =
      kind === 'products' ? await this.prisma.client.product.count({ where: { restaurantId } }) :
      kind === 'menus' ? await this.prisma.client.menu.count({ where: { restaurantId } }) :
      await this.prisma.client.restaurantMember.count({ where: { restaurantId } });

    if (count >= limit) {
      throw errors.forbiddenSubscription('SUBSCRIPTION_LIMIT',
        `Your plan allows at most ${limit} ${kind}. Upgrade to add more.`);
    }
  }

  /** Bytes of uploaded media this restaurant has on record. */
  async storageUsageBytes(restaurantId: string): Promise<number> {
    const agg = await this.prisma.client.mediaAsset.aggregate({
      where: { restaurantId },
      _sum: { bytes: true },
    });
    return agg._sum.bytes ?? 0;
  }

  /** Storage quota in bytes for the restaurant's effective plan; null = unlimited. */
  async storageQuotaBytes(restaurantId: string): Promise<number | null> {
    const effective = await this.effectivePlan(restaurantId);
    if (!effective || effective.plan.maxStorageMb === null || effective.plan.maxStorageMb === undefined) {
      return null;
    }
    return effective.plan.maxStorageMb * 1024 * 1024;
  }

  /** Reject when storing `incomingBytes` would pass the plan's storage quota. */
  async assertStorageAvailable(restaurantId: string, incomingBytes: number): Promise<void> {
    const quota = await this.storageQuotaBytes(restaurantId);
    if (quota === null) return;
    const used = await this.storageUsageBytes(restaurantId);
    if (used + incomingBytes > quota) {
      const mb = (n: number) => Math.round((n / (1024 * 1024)) * 10) / 10;
      throw errors.forbiddenSubscription(
        'STORAGE_QUOTA_EXCEEDED',
        `Your plan allows ${mb(quota)} MB of image storage and ${mb(used)} MB is used. Remove images or upgrade.`,
      );
    }
  }

  async cancel(restaurantId: string) {
    const sub = await this.current(restaurantId);
    if (!sub) throw errors.badRequest('SUBSCRIPTION_NOT_FOUND', 'No subscription to cancel');
    if (sub.status === 'CANCELLED' || sub.status === 'EXPIRED') {
      throw errors.badRequest('SUBSCRIPTION_NOT_ACTIVE', 'Subscription is already ended');
    }
    return this.prisma.client.subscription.update({
      where: { id: sub.id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
      include: { plan: true },
    });
  }

  /** Undo a cancel while the paid period is still running. No charge: it was already paid. */
  async resume(restaurantId: string) {
    const sub = await this.current(restaurantId);
    if (!sub || sub.status !== 'CANCELLED' || !sub.currentPeriodEnd || sub.currentPeriodEnd <= new Date()) {
      throw errors.badRequest('SUBSCRIPTION_NOT_RESUMABLE', 'Only a cancelled subscription with time left can be resumed');
    }
    return this.prisma.client.subscription.update({
      where: { id: sub.id },
      data: { status: 'ACTIVE', cancelledAt: null },
      include: { plan: true },
    });
  }

  /**
   * Lifecycle sweeper (called by an interval job in the module and directly
   * by tests): TRIAL past trial end -> EXPIRED; CANCELLED past period end ->
   * EXPIRED; ACTIVE past period end + grace -> SUSPENDED; ACTIVE past period
   * end within grace -> PAST_DUE.
   */
  async sweep(now = new Date()): Promise<{ expired: number; suspended: number; pastDue: number }> {
    const graceCutoff = new Date(now.getTime() - GRACE_DAYS * 24 * 3600 * 1000);

    const expired = await this.prisma.client.subscription.updateMany({
      where: {
        OR: [
          { status: 'TRIAL', trialEndsAt: { lt: now } },
          { status: 'CANCELLED', currentPeriodEnd: { lt: now } },
          { status: 'PAST_DUE', currentPeriodEnd: { lt: graceCutoff } },
        ],
      },
      data: { status: 'EXPIRED' },
    });
    const pastDue = await this.prisma.client.subscription.updateMany({
      where: { status: 'ACTIVE', currentPeriodEnd: { lt: now } },
      data: { status: 'PAST_DUE' },
    });
    const suspended = await this.prisma.client.subscription.updateMany({
      where: { status: 'PAST_DUE', currentPeriodEnd: { lt: graceCutoff } },
      data: { status: 'SUSPENDED' },
    });
    return {
      expired: expired.count,
      suspended: suspended.count,
      pastDue: pastDue.count,
    };
  }
}
