import { Injectable } from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async overview() {
    const [restaurants, users, subscriptions] = await Promise.all([
      this.prisma.restaurant.count(),
      this.prisma.user.count(),
      this.prisma.subscription.groupBy({ by: ['status'], _count: true }),
    ]);
    return {
      restaurants,
      users,
      subscriptionsByStatus: Object.fromEntries(subscriptions.map((s) => [s.status, s._count])),
    };
  }

  async listRestaurants(query?: string, status?: SubscriptionStatus) {
    const where: Prisma.RestaurantWhereInput = {
      ...(query ? { OR: [{ name: { contains: query, mode: 'insensitive' } }, { slug: { contains: query, mode: 'insensitive' } }] } : {}),
      ...(status ? { subscriptions: { some: { status } } } : {}),
    };
    const rows = await this.prisma.restaurant.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        members: { where: { role: 'OWNER' }, include: { user: { select: { email: true, name: true } } }, take: 1 },
        subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, include: { plan: { select: { name: true, code: true } } } },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      createdAt: r.createdAt,
      owner: r.members[0] ? { email: r.members[0].user.email, name: r.members[0].user.name } : null,
      subscription: r.subscriptions[0]
        ? { status: r.subscriptions[0].status, plan: r.subscriptions[0].plan.name, interval: r.subscriptions[0].interval }
        : null,
    }));
  }

  /** Suspend: builder writes stop (SUSPENDED is not a usable status). */
  async suspendRestaurant(restaurantId: string, adminId: string, reason?: string) {
    const sub = await this.latestSubscription(restaurantId);
    if (sub.status === 'SUSPENDED') throw errors.badRequest('ALREADY_SUSPENDED', 'Restaurant is already suspended');
    const updated = await this.prisma.subscription.update({
      where: { id: sub.id },
      data: { status: 'SUSPENDED' },
    });
    await this.audit(adminId, 'restaurants.suspend', 'restaurant', restaurantId, { reason: reason ?? null, from: sub.status });
    return { id: updated.id, restaurantId, status: updated.status };
  }

  /** Unsuspend back to the strongest still-valid status. */
  async unsuspendRestaurant(restaurantId: string, adminId: string) {
    const sub = await this.latestSubscription(restaurantId);
    if (sub.status !== 'SUSPENDED') throw errors.badRequest('NOT_SUSPENDED', 'Restaurant is not suspended');
    const now = new Date();
    const next: SubscriptionStatus =
      sub.trialEndsAt && sub.trialEndsAt > now ? 'TRIAL'
      : sub.currentPeriodEnd && sub.currentPeriodEnd > now ? 'ACTIVE'
      : 'EXPIRED';
    const updated = await this.prisma.subscription.update({ where: { id: sub.id }, data: { status: next } });
    await this.audit(adminId, 'restaurants.unsuspend', 'restaurant', restaurantId, { to: next });
    return { id: updated.id, restaurantId, status: updated.status };
  }

  async listUsers(query?: string) {
    const users = await this.prisma.user.findMany({
      where: query ? { OR: [{ email: { contains: query, mode: 'insensitive' } }, { name: { contains: query, mode: 'insensitive' } }] } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true, email: true, name: true, createdAt: true, emailVerifiedAt: true,
        _count: { select: { memberships: true } },
      },
    });
    return users.map((u) => ({
      id: u.id, email: u.email, name: u.name, createdAt: u.createdAt,
      emailVerified: !!u.emailVerifiedAt, restaurants: u._count.memberships,
    }));
  }

  async auditLog(take = 50) {
    const rows = await this.prisma.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take });
    const admins = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.adminId))] } },
      select: { id: true, email: true },
    });
    const emailById = new Map(admins.map((a) => [a.id, a.email]));
    return rows.map((r) => ({ ...r, adminEmail: emailById.get(r.adminId) ?? null }));
  }

  async createCoupon(adminId: string, dto: { code: string; percentOff?: number; amountOff?: number; maxRedemptions?: number; expiresAt?: string }) {
    if (dto.percentOff == null && dto.amountOff == null) {
      throw errors.badRequest('COUPON_NO_DISCOUNT', 'Coupon needs percentOff or amountOff');
    }
    const coupon = await this.prisma.coupon.create({
      data: {
        code: dto.code,
        percentOff: dto.percentOff ?? null,
        amountOff: dto.amountOff ?? null,
        maxRedemptions: dto.maxRedemptions ?? null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
      },
    });
    await this.audit(adminId, 'coupons.create', 'coupon', coupon.id, { code: coupon.code });
    return coupon;
  }

  listCoupons() {
    return this.prisma.coupon.findMany({
      orderBy: { code: 'asc' },
      include: { _count: { select: { redemptions: true } } },
    });
  }

  async deactivateCoupon(adminId: string, couponId: string) {
    const coupon = await this.prisma.coupon.update({ where: { id: couponId }, data: { isActive: false } });
    await this.audit(adminId, 'coupons.deactivate', 'coupon', coupon.id, { code: coupon.code });
    return coupon;
  }

  private async latestSubscription(restaurantId: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
    });
    if (!sub) throw errors.restaurantNotFound();
    return sub;
  }

  private async audit(adminId: string, action: string, targetType: string, targetId: string, metadata?: Prisma.InputJsonValue) {
    await this.prisma.adminAuditLog.create({
      data: { adminId, action, targetType, targetId, metadata: metadata ?? Prisma.JsonNull },
    });
  }
}
