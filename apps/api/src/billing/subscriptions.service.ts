import { Injectable } from '@nestjs/common';
import { Plan, Prisma, RestaurantRole, Subscription, SubscriptionStatus } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { writeSystemEvent } from '../admin/restaurant-log';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';

export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 3;

/** The counts a plan caps. Couriers are capped separately by maxCouriers. */
export type LimitKind = 'products' | 'menus' | 'teamMembers';

/** Staff the plan grants beyond the owner account: everyone except the owner
 *  (who is not a team member the plan sells) and couriers (their own cap). */
const TEAM_ROLES: RestaurantRole[] = [RestaurantRole.MANAGER, RestaurantRole.CASHIER, RestaurantRole.KITCHEN];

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

  async assertWithinLimit(restaurantId: string, kind: LimitKind): Promise<void> {
    await this.checkLimit(this.prisma.client as unknown as Prisma.TransactionClient, restaurantId, kind);
  }

  /**
   * The same check inside the caller's transaction, after locking the
   * restaurant row. Two requests that both read a count under the limit cannot
   * both insert: the second waits for the first to commit and then sees it.
   */
  async assertWithinLimitTx(tx: Prisma.TransactionClient, restaurantId: string, kind: LimitKind): Promise<void> {
    await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurantId}::uuid FOR UPDATE`;
    await this.checkLimit(tx, restaurantId, kind);
  }

  private async checkLimit(
    db: Prisma.TransactionClient,
    restaurantId: string,
    kind: LimitKind,
  ): Promise<void> {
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

    let count: number;
    if (kind === 'products') {
      count = await db.product.count({ where: { restaurantId } });
    } else if (kind === 'menus') {
      count = await db.menu.count({ where: { restaurantId } });
    } else {
      // Team members are the staff the plan grants beyond the owner account,
      // counted the way couriers are: accounts plus open invitations, so a
      // pending invite cannot be used to slip past the cap.
      const [members, openInvites] = await Promise.all([
        db.restaurantMember.count({ where: { restaurantId, role: { in: TEAM_ROLES } } }),
        db.staffInvite.count({
          where: { restaurantId, role: { in: TEAM_ROLES }, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        }),
      ]);
      count = members + openInvites;
    }

    if (count >= limit) {
      const noun = kind === 'teamMembers' ? 'team members' : kind;
      throw errors.forbiddenSubscription('SUBSCRIPTION_LIMIT',
        `Your plan allows at most ${limit} ${noun}. Upgrade to add more.`);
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
    if (used + incomingBytes > quota) throw this.storageRefusal(quota, used);
  }

  /**
   * The storage check inside the caller's transaction, after locking the
   * restaurant row, so two uploads landing together cannot both pass the
   * quota and together exceed it.
   */
  async assertStorageAvailableTx(
    tx: Prisma.TransactionClient,
    restaurantId: string,
    incomingBytes: number,
  ): Promise<void> {
    await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurantId}::uuid FOR UPDATE`;
    const quota = await this.storageQuotaBytes(restaurantId);
    if (quota === null) return;
    const agg = await tx.mediaAsset.aggregate({ where: { restaurantId }, _sum: { bytes: true } });
    const used = agg._sum.bytes ?? 0;
    if (used + incomingBytes > quota) throw this.storageRefusal(quota, used);
  }

  private storageRefusal(quota: number, used: number) {
    const mb = (n: number) => Math.round((n / (1024 * 1024)) * 10) / 10;
    return errors.forbiddenSubscription(
      'STORAGE_QUOTA_EXCEEDED',
      `Your plan allows ${mb(quota)} MB of image storage and ${mb(used)} MB is used. Remove images or upgrade.`,
    );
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
   * by tests). One ladder, no overlaps:
   *   ACTIVE    past period end          -> PAST_DUE   (still usable)
   *   PAST_DUE  past period end + grace  -> SUSPENDED  (not usable, recoverable)
   *   TRIAL     past trial end           -> EXPIRED
   *   CANCELLED past period end          -> EXPIRED
   * EXPIRED therefore means "the trial ran out" or "a cancellation ran out",
   * never "missed a payment": that restaurant is suspended and a payment brings
   * it back.
   */
  async sweep(now = new Date()): Promise<{ expired: number; suspended: number; pastDue: number }> {
    // Cross-tenant by nature: there is no restaurant in the request, so there is
    // no tenant context to scope these updates to, and the RLS client matches
    // zero rows. This is the job AdminPrismaService's docstring names: a system
    // sweep that must see every tenant. Scoping it to one restaurant would
    // silently stop every trial and paid period from ever expiring.
    const graceCutoff = new Date(now.getTime() - GRACE_DAYS * 24 * 3600 * 1000);

    const expiredWhere = {
      OR: [
        { status: 'TRIAL' as const, trialEndsAt: { lt: now } },
        { status: 'CANCELLED' as const, currentPeriodEnd: { lt: now } },
      ],
    };
    const pastDueWhere = { status: 'ACTIVE' as const, currentPeriodEnd: { lt: now } };
    const suspendedWhere = { status: 'PAST_DUE' as const, currentPeriodEnd: { lt: graceCutoff } };

    // The ids are read before the update so the restaurant timeline can say
    // which tenants moved. The update itself is unchanged: same where, same
    // one statement. A row that changes between the read and the update would
    // only cost a missing timeline entry, never a wrong status.
    const expiring = await this.adminDb.client.subscription.findMany({ where: expiredWhere, select: { restaurantId: true } });
    const lapsing = await this.adminDb.client.subscription.findMany({ where: pastDueWhere, select: { restaurantId: true } });
    const suspending = await this.adminDb.client.subscription.findMany({ where: suspendedWhere, select: { restaurantId: true } });

    const expired = await this.adminDb.client.subscription.updateMany({ where: expiredWhere, data: { status: 'EXPIRED' } });
    const pastDue = await this.adminDb.client.subscription.updateMany({ where: pastDueWhere, data: { status: 'PAST_DUE' } });
    const suspended = await this.adminDb.client.subscription.updateMany({ where: suspendedWhere, data: { status: 'SUSPENDED' } });

    for (const { restaurantId } of expiring) {
      await writeSystemEvent(this.adminDb.client, 'subscriptions.expired', restaurantId, { at: now });
    }
    for (const { restaurantId } of lapsing) {
      await writeSystemEvent(this.adminDb.client, 'subscriptions.past_due', restaurantId, { at: now });
    }
    for (const { restaurantId } of suspending) {
      await writeSystemEvent(this.adminDb.client, 'subscriptions.suspended', restaurantId, { at: now });
    }

    return {
      expired: expired.count,
      suspended: suspended.count,
      pastDue: pastDue.count,
    };
  }
}
