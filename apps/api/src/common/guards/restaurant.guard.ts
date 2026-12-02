import { isUsable } from '../../billing/subscriptions.service';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RestaurantRole } from '@prisma/client';
import { AdminPrismaService } from '../../prisma/admin-prisma.service';
import { RESTAURANT_ROLES_KEY } from '../decorators';
import { errors } from '../errors';

/**
 * Resolves restaurantId from the route, loads the caller's membership, and
 * uses the bypass client: this membership lookup IS the authorization
 * decision, so it must be able to read every tenant's membership rows.
 * enforces @RestaurantRoles(). Non-members get 404 (existence is not
 * disclosed). Members with the wrong role get 403.
 */
@Injectable()
export class RestaurantGuard implements CanActivate {
  constructor(
    private readonly prisma: AdminPrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const user = req.user as { id: string } | undefined;
    const restaurantId = req.params?.restaurantId as string | undefined;
    if (!user || !restaurantId) throw errors.restaurantNotFound();

    const membership = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: user.id } },
    });
    if (!membership) throw errors.restaurantNotFound();

    // Staff accounts only work while the plan includes them; on a downgrade
    // they are disabled (data kept) and come back on re-upgrade.
    if (membership.role !== 'OWNER') {
      const sub = await this.prisma.client.subscription.findFirst({
        where: { restaurantId }, include: { plan: true }, orderBy: { createdAt: 'desc' },
      });
      const usable = sub && isUsable(sub);
      if (!usable || !sub.plan.staffAccounts) throw errors.staffDisabled();
    }

    const required = this.reflector.getAllAndOverride<RestaurantRole[]>(
      RESTAURANT_ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (required && required.length > 0) {
      const rank: Record<RestaurantRole, number> = { OWNER: 4, MANAGER: 3, CASHIER: 2, KITCHEN: 1 };
      const ok = required.some((r) => rank[membership.role] >= rank[r]);
      if (!ok) throw errors.forbiddenRole();
    }

    req.membership = membership;
    return true;
  }
}
