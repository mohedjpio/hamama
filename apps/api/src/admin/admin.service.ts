import { Injectable } from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { CreatePlanDto, UpdatePlanDto } from './plan.dto';
import { CacheService, PUBLIC_MENU_KEY } from '../cache/cache.service';
import { generateTotpSecret, totpUri, verifyTotp } from '../common/totp.util';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async overview() {
    const [restaurants, users, subscriptions] = await Promise.all([
      this.prisma.client.restaurant.count(),
      this.prisma.client.user.count(),
      this.prisma.client.subscription.groupBy({ by: ['status'], _count: true }),
    ]);
    return {
      restaurants,
      users,
      subscriptionsByStatus: Object.fromEntries(subscriptions.map((s) => [s.status, s._count])),
    };
  }

  /**
   * Platform-wide dashboard for the superadmin: all-time totals, a daily
   * series (new restaurants/users, orders, revenue, menu traffic) over the
   * window, and the top restaurants by orders. Revenue counts non-cancelled
   * orders at their final totals; traffic comes from the analytics rollup.
   */
  async platformStats(days: number) {
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);
    const round = (n: number) => Math.round(n * 100) / 100;

    const [restaurants, users, ordersAll, revenueAll, subscriptions, trafficAll] = await Promise.all([
      this.prisma.client.restaurant.count(),
      this.prisma.client.user.count(),
      this.prisma.client.order.count(),
      this.prisma.client.order.aggregate({ _sum: { total: true }, where: { status: { not: 'CANCELLED' } } }),
      this.prisma.client.subscription.groupBy({ by: ['status'], _count: true }),
      this.prisma.client.dailyAnalytics.aggregate({ _sum: { menuViews: true, qrScans: true } }),
    ]);

    const [orders, newRestaurants, newUsers, analytics] = await Promise.all([
      this.prisma.client.order.findMany({
        where: { createdAt: { gte: since } },
        select: { restaurantId: true, status: true, total: true, createdAt: true },
      }),
      this.prisma.client.restaurant.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
      this.prisma.client.user.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
      this.prisma.client.dailyAnalytics.findMany({
        where: { date: { gte: since } },
        select: { date: true, menuViews: true, qrScans: true },
      }),
    ]);

    interface DayBucket { orders: number; revenue: number; newRestaurants: number; newUsers: number; menuViews: number; qrScans: number }
    const byDay = new Map<string, DayBucket>();
    const bucket = (d: string): DayBucket => {
      const cur = byDay.get(d) ?? { orders: 0, revenue: 0, newRestaurants: 0, newUsers: 0, menuViews: 0, qrScans: 0 };
      byDay.set(d, cur);
      return cur;
    };
    const day = (d: Date) => d.toISOString().slice(0, 10);

    const perRestaurant = new Map<string, { orders: number; revenue: number }>();
    for (const o of orders) {
      if (o.status !== 'CANCELLED') {
        const b = bucket(day(o.createdAt));
        b.orders++;
        b.revenue += Number(o.total);
        const r = perRestaurant.get(o.restaurantId) ?? { orders: 0, revenue: 0 };
        r.orders++;
        r.revenue += Number(o.total);
        perRestaurant.set(o.restaurantId, r);
      }
    }
    for (const r of newRestaurants) bucket(day(r.createdAt)).newRestaurants++;
    for (const u of newUsers) bucket(day(u.createdAt)).newUsers++;
    for (const a of analytics) {
      const b = bucket(day(a.date));
      b.menuViews += a.menuViews;
      b.qrScans += a.qrScans;
    }

    const series: ({ date: string } & DayBucket)[] = [];
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000).toISOString().slice(0, 10);
      const b = byDay.get(d) ?? { orders: 0, revenue: 0, newRestaurants: 0, newUsers: 0, menuViews: 0, qrScans: 0 };
      series.push({ date: d, ...b, revenue: round(b.revenue) });
    }

    const topIds = [...perRestaurant.entries()].sort((a, b) => b[1].orders - a[1].orders).slice(0, 10);
    const names = new Map<string, { name: string; slug: string }>();
    if (topIds.length) {
      const rows = await this.prisma.client.restaurant.findMany({
        where: { id: { in: topIds.map(([id]) => id) } },
        select: { id: true, name: true, slug: true },
      });
      for (const r of rows) names.set(r.id, { name: r.name, slug: r.slug });
    }
    const topRestaurants = topIds.map(([id, s]) => ({
      id,
      name: names.get(id)?.name ?? '(deleted)',
      slug: names.get(id)?.slug ?? '',
      orders: s.orders,
      revenue: round(s.revenue),
    }));

    return {
      days,
      totals: {
        restaurants,
        users,
        orders: ordersAll,
        revenue: round(Number(revenueAll._sum.total ?? 0)),
        menuViews: trafficAll._sum.menuViews ?? 0,
        qrScans: trafficAll._sum.qrScans ?? 0,
        subscriptionsByStatus: Object.fromEntries(subscriptions.map((s) => [s.status, s._count])),
      },
      series,
      topRestaurants,
    };
  }

  async listRestaurants(query?: string, status?: SubscriptionStatus) {
    const where: Prisma.RestaurantWhereInput = {
      ...(query ? { OR: [{ name: { contains: query, mode: 'insensitive' } }, { slug: { contains: query, mode: 'insensitive' } }] } : {}),
      ...(status ? { subscriptions: { some: { status } } } : {}),
    };
    const rows = await this.prisma.client.restaurant.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        members: { where: { role: 'OWNER' }, include: { user: { select: { email: true, name: true } } }, take: 1 },
        subscriptions: { orderBy: { createdAt: 'desc' }, take: 1, include: { plan: { select: { name: true, code: true } } } },
      },
    });
    const courierCounts = new Map(
      (await this.prisma.client.restaurantMember.groupBy({
        by: ['restaurantId'], where: { role: 'COURIER', restaurantId: { in: rows.map((r) => r.id) } }, _count: { _all: true },
      })).map((g) => [g.restaurantId, g._count._all]),
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      createdAt: r.createdAt,
      couriers: courierCounts.get(r.id) ?? 0,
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
    const updated = await this.prisma.client.subscription.update({
      where: { id: sub.id },
      data: { status: 'SUSPENDED' },
    });
    await this.audit(adminId, 'restaurants.suspend', 'restaurant', restaurantId, { reason: reason ?? null, from: sub.status });
    await this.invalidatePublicMenu(restaurantId);
    return { id: updated.id, restaurantId, status: updated.status };
  }

  /**
   * Unsuspend back to the strongest still-valid status. A row only reaches
   * SUSPENDED by lapsing past its grace, so the fallback is PAST_DUE (behind
   * the paywall, recoverable with a payment), never EXPIRED: that status is
   * reserved for a trial or a cancellation that ran out.
   */
  async unsuspendRestaurant(restaurantId: string, adminId: string) {
    const sub = await this.latestSubscription(restaurantId);
    if (sub.status !== 'SUSPENDED') throw errors.badRequest('NOT_SUSPENDED', 'Restaurant is not suspended');
    const now = new Date();
    const next: SubscriptionStatus =
      sub.trialEndsAt && sub.trialEndsAt > now ? 'TRIAL'
      : sub.currentPeriodEnd && sub.currentPeriodEnd > now ? 'ACTIVE'
      : 'PAST_DUE';
    const updated = await this.prisma.client.subscription.update({ where: { id: sub.id }, data: { status: next } });
    await this.audit(adminId, 'restaurants.unsuspend', 'restaurant', restaurantId, { to: next });
    await this.invalidatePublicMenu(restaurantId);
    return { id: updated.id, restaurantId, status: updated.status };
  }

  async listUsers(query?: string) {
    const users = await this.prisma.client.user.findMany({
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
    const rows = await this.prisma.client.adminAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take });
    const admins = await this.prisma.client.user.findMany({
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
    if (dto.percentOff != null && (!Number.isInteger(dto.percentOff) || dto.percentOff < 1 || dto.percentOff > 99)) {
      throw errors.badRequest('COUPON_PERCENT_INVALID', 'percentOff must be a whole number from 1 to 99');
    }
    if (dto.amountOff != null && (typeof dto.amountOff !== 'number' || !Number.isFinite(dto.amountOff) || dto.amountOff <= 0)) {
      throw errors.badRequest('COUPON_AMOUNT_INVALID', 'amountOff must be a positive number');
    }
    const taken = await this.prisma.client.coupon.findFirst({ where: { code: { equals: dto.code, mode: 'insensitive' } }, select: { id: true } });
    if (taken) throw errors.badRequest('COUPON_CODE_TAKEN', 'A coupon with this code already exists');
    const coupon = await this.prisma.client.coupon.create({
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
    return this.prisma.client.coupon.findMany({
      orderBy: { code: 'asc' },
      include: { _count: { select: { redemptions: true } } },
    });
  }

  async deactivateCoupon(adminId: string, couponId: string) {
    const coupon = await this.prisma.client.coupon.update({ where: { id: couponId }, data: { isActive: false } });
    await this.audit(adminId, 'coupons.deactivate', 'coupon', coupon.id, { code: coupon.code });
    return coupon;
  }

  // ---------- Platform admins & roles ----------

  async listAdmins() {
    const rows = await this.prisma.client.platformAdmin.findMany({
      include: {
        user: { select: { id: true, email: true, name: true, createdAt: true } },
        role: { select: { id: true, name: true, permissions: { select: { action: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((a) => ({
      userId: a.userId,
      email: a.user.email,
      name: a.user.name,
      since: a.createdAt,
      totpEnabled: a.totpEnabled,
      role: a.role ? { id: a.role.id, name: a.role.name, permissions: a.role.permissions.map((p) => p.action) } : null,
    }));
  }

  async grantAdmin(adminId: string, email: string, roleId: string) {
    const user = await this.prisma.client.user.findUnique({ where: { email } });
    if (!user) throw errors.badRequest('USER_NOT_FOUND', 'No user with this email');
    const role = await this.prisma.client.platformRole.findUnique({ where: { id: roleId } });
    if (!role) throw errors.badRequest('ROLE_NOT_FOUND', 'No role with this id');
    const row = await this.prisma.client.platformAdmin.upsert({
      where: { userId: user.id },
      update: { roleId },
      create: { userId: user.id, roleId },
    });
    await this.audit(adminId, 'admins.grant', 'user', user.id, { email, role: role.name });
    return { userId: row.userId, roleId: row.roleId };
  }

  async revokeAdmin(adminId: string, userId: string) {
    if (adminId === userId) throw errors.badRequest('CANNOT_REVOKE_SELF', 'You cannot revoke your own admin access');
    const existing = await this.prisma.client.platformAdmin.findUnique({ where: { userId } });
    if (!existing) throw errors.badRequest('NOT_AN_ADMIN', 'This user is not a platform admin');
    await this.prisma.client.platformAdmin.delete({ where: { userId } });
    await this.audit(adminId, 'admins.revoke', 'user', userId, {});
    return { revoked: true };
  }

  async listRoles() {
    const roles = await this.prisma.client.platformRole.findMany({
      include: { permissions: { select: { action: true } }, _count: { select: { admins: true } } },
      orderBy: { name: 'asc' },
    });
    return roles.map((r) => ({ id: r.id, name: r.name, permissions: r.permissions.map((p) => p.action), admins: r._count.admins }));
  }

  async createRole(adminId: string, name: string, permissions: string[]) {
    const role = await this.prisma.client.platformRole.create({
      data: { name, permissions: { create: permissions.map((action) => ({ action })) } },
    });
    await this.audit(adminId, 'admins.role_create', 'role', role.id, { name, permissions });
    return { id: role.id, name: role.name };
  }

  // ---------- Admin 2FA (TOTP) ----------

  async totpSetup(adminId: string) {
    const admin = await this.prisma.client.platformAdmin.findUnique({ where: { userId: adminId }, include: { user: true } });
    if (!admin) throw errors.badRequest('NOT_ADMIN', 'Not a platform admin');
    const secret = generateTotpSecret();
    await this.prisma.client.platformAdmin.update({ where: { userId: adminId }, data: { totpSecret: secret, totpEnabled: false } });
    return { secret, uri: totpUri(secret, admin.user.email) };
  }

  async totpEnable(adminId: string, code: string) {
    const admin = await this.prisma.client.platformAdmin.findUnique({ where: { userId: adminId } });
    if (!admin?.totpSecret) throw errors.badRequest('TOTP_NOT_SET_UP', 'Run setup first');
    if (!verifyTotp(admin.totpSecret, code)) throw errors.badRequest('TOTP_INVALID', 'Invalid code');
    await this.prisma.client.platformAdmin.update({ where: { userId: adminId }, data: { totpEnabled: true } });
    await this.audit(adminId, 'admins.2fa_enable', 'user', adminId, {});
    return { enabled: true };
  }

  async totpDisable(adminId: string, code: string) {
    const admin = await this.prisma.client.platformAdmin.findUnique({ where: { userId: adminId } });
    if (!admin?.totpEnabled || !admin.totpSecret) throw errors.badRequest('TOTP_NOT_ENABLED', '2FA is not enabled');
    if (!verifyTotp(admin.totpSecret, code)) throw errors.badRequest('TOTP_INVALID', 'Invalid code');
    await this.prisma.client.platformAdmin.update({ where: { userId: adminId }, data: { totpEnabled: false, totpSecret: null } });
    await this.audit(adminId, 'admins.2fa_disable', 'user', adminId, {});
    return { enabled: false };
  }

  // ---------- Subscription actions ----------

  async listPlans() {
    return this.prisma.client.plan.findMany({ where: { isActive: true }, orderBy: { monthlyPrice: 'asc' } });
  }

  // ---------- Plan management ----------

  /** Every plan, active or not, with how many restaurants sit on it right now. */
  async listAllPlans() {
    const plans = await this.prisma.client.plan.findMany({ orderBy: [{ isActive: 'desc' }, { monthlyPrice: 'asc' }] });
    const counts = await this.prisma.client.subscription.groupBy({ by: ['planId'], _count: { _all: true } });
    const byPlan = new Map(counts.map((c) => [c.planId, c._count._all]));
    return plans.map((p) => ({ ...p, subscribers: byPlan.get(p.id) ?? 0 }));
  }

  async createPlan(adminId: string, dto: CreatePlanDto) {
    const exists = await this.prisma.client.plan.findUnique({ where: { code: dto.code } });
    if (exists) throw errors.badRequest('PLAN_CODE_TAKEN', 'A plan with this code already exists');
    const plan = await this.prisma.client.plan.create({
      data: {
        code: dto.code, name: dto.name, monthlyPrice: dto.monthlyPrice, annualPrice: dto.annualPrice,
        currency: dto.currency ?? 'EGP',
        maxProducts: dto.maxProducts ?? null, maxMenus: dto.maxMenus ?? null,
        maxTeamMembers: dto.maxTeamMembers ?? null, maxStorageMb: dto.maxStorageMb ?? null,
        staffAccounts: dto.staffAccounts ?? false, maxCouriers: dto.maxCouriers ?? 0, analyticsEnabled: dto.analyticsEnabled ?? false,
        advancedCustomization: dto.advancedCustomization ?? false,
      },
    });
    await this.audit(adminId, 'plans.create', 'plan', plan.id, { code: plan.code, name: plan.name });
    return plan;
  }

  async updatePlan(adminId: string, planId: string, dto: UpdatePlanDto) {
    const before = await this.prisma.client.plan.findUnique({ where: { id: planId } });
    if (!before) throw errors.planNotFound();
    const data = Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)) as Prisma.PlanUpdateInput;
    if (Object.keys(data).length === 0) throw errors.badRequest('NO_CHANGES', 'Nothing to update');
    const after = await this.prisma.client.plan.update({ where: { id: planId }, data });
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const k of Object.keys(data)) {
      const f = (before as Record<string, unknown>)[k]; const t = (after as Record<string, unknown>)[k];
      if (String(f) !== String(t)) changes[k] = { from: f == null ? null : String(f), to: t == null ? null : String(t) };
    }
    await this.audit(adminId, 'plans.update', 'plan', planId, { code: after.code, changes } as Prisma.InputJsonValue);
    return after;
  }

  /** Stops new sales only: existing subscribers keep the plan and its limits. */
  async setPlanActive(adminId: string, planId: string, active: boolean) {
    const plan = await this.prisma.client.plan.findUnique({ where: { id: planId } });
    if (!plan) throw errors.planNotFound();
    // New restaurants start their trial on this plan (see SubscriptionsService.startTrial).
    if (!active && plan.code === 'starter') {
      throw errors.badRequest('PLAN_PROTECTED', 'The starter plan is the trial default and cannot be deactivated');
    }
    const updated = await this.prisma.client.plan.update({ where: { id: planId }, data: { isActive: active } });
    await this.audit(adminId, active ? 'plans.activate' : 'plans.deactivate', 'plan', planId, { code: plan.code });
    return updated;
  }

  async extendTrial(restaurantId: string, adminId: string, days: number) {
    if (!Number.isInteger(days) || days < 1 || days > 365) throw errors.badRequest('BAD_DAYS', 'Days must be 1-365');
    const sub = await this.latestSubscription(restaurantId);
    const base = sub.trialEndsAt && sub.trialEndsAt > new Date() ? sub.trialEndsAt : new Date();
    const trialEndsAt = new Date(base.getTime() + days * 24 * 3600 * 1000);
    const updated = await this.prisma.client.subscription.update({
      where: { id: sub.id },
      data: { trialEndsAt, status: sub.status === 'EXPIRED' ? 'TRIAL' : sub.status },
    });
    await this.audit(adminId, 'subscriptions.extend_trial', 'restaurant', restaurantId, { days, trialEndsAt });
    await this.invalidatePublicMenu(restaurantId);
    return { id: updated.id, status: updated.status, trialEndsAt: updated.trialEndsAt };
  }

  async changePlan(restaurantId: string, adminId: string, planId: string) {
    const plan = await this.prisma.client.plan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive) throw errors.badRequest('PLAN_NOT_FOUND', 'No active plan with this id');
    const sub = await this.latestSubscription(restaurantId);
    const updated = await this.prisma.client.subscription.update({ where: { id: sub.id }, data: { planId } });
    await this.audit(adminId, 'subscriptions.change_plan', 'restaurant', restaurantId, { from: sub.planId, to: planId, plan: plan.name });
    return { id: updated.id, planId: updated.planId };
  }

  async activateSubscription(restaurantId: string, adminId: string) {
    const sub = await this.latestSubscription(restaurantId);
    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 3600 * 1000);
    const updated = await this.prisma.client.subscription.update({
      where: { id: sub.id },
      data: { status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: periodEnd },
    });
    await this.audit(adminId, 'subscriptions.activate', 'restaurant', restaurantId, { currentPeriodEnd: periodEnd });
    await this.invalidatePublicMenu(restaurantId);
    return { id: updated.id, status: updated.status, currentPeriodEnd: updated.currentPeriodEnd };
  }

  // ---------- Platform analytics ----------

  async analytics(days: number) {
    const capped = Math.min(Math.max(days, 1), 90);
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (capped - 1));

    const [users, restaurants, views] = await Promise.all([
      this.prisma.client.user.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
      this.prisma.client.restaurant.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
      this.prisma.client.dailyAnalytics.findMany({ where: { date: { gte: since } }, select: { date: true, menuViews: true, qrScans: true } }),
    ]);

    const day = (d: Date) => d.toISOString().slice(0, 10);
    const buckets = new Map<string, { date: string; signups: number; restaurants: number; menuViews: number; qrScans: number }>();
    for (let i = 0; i < capped; i++) {
      const d = new Date(since.getTime() + i * 24 * 3600 * 1000);
      buckets.set(day(d), { date: day(d), signups: 0, restaurants: 0, menuViews: 0, qrScans: 0 });
    }
    for (const u of users) buckets.get(day(u.createdAt))!.signups++;
    for (const r of restaurants) buckets.get(day(r.createdAt))!.restaurants++;
    for (const v of views) {
      const b = buckets.get(day(v.date));
      if (b) { b.menuViews += v.menuViews; b.qrScans += v.qrScans; }
    }
    const daily = [...buckets.values()];
    return {
      days: capped,
      daily,
      totals: {
        signups: daily.reduce((a, b) => a + b.signups, 0),
        restaurants: daily.reduce((a, b) => a + b.restaurants, 0),
        menuViews: daily.reduce((a, b) => a + b.menuViews, 0),
        qrScans: daily.reduce((a, b) => a + b.qrScans, 0),
      },
    };
  }

  private async invalidatePublicMenu(restaurantId: string) {
    const r = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { slug: true } });
    if (r) await this.cache.invalidate(PUBLIC_MENU_KEY(r.slug));
  }

  private async latestSubscription(restaurantId: string) {
    const sub = await this.prisma.client.subscription.findFirst({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
    });
    if (!sub) throw errors.restaurantNotFound();
    return sub;
  }

  private async audit(adminId: string, action: string, targetType: string, targetId: string, metadata?: Prisma.InputJsonValue) {
    await this.prisma.client.adminAuditLog.create({
      data: { adminId, action, targetType, targetId, metadata: metadata ?? Prisma.JsonNull },
    });
  }
}
