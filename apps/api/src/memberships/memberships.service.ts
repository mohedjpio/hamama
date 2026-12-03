import { Injectable, Logger } from '@nestjs/common';
import { Prisma, RestaurantRole } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { MailerService } from '../auth/mailer.service';
import { sha256 } from '../auth/token.service';
import { errors } from '../common/errors';
import { InviteStaffDto } from './dto/membership.dto';

export const INVITE_TTL_MS = 7 * 24 * 3600 * 1000;

@Injectable()
export class MembershipsService {
  private readonly logger = new Logger('Memberships');

  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    private readonly mailer: MailerService,
  ) {}

  private async staffAllowed(restaurantId: string): Promise<boolean> {
    const eff = await this.subscriptions.effectivePlan(restaurantId);
    return !!eff && eff.plan.staffAccounts === true;
  }

  async overview(restaurantId: string) {
    const eff = await this.subscriptions.effectivePlan(restaurantId);
    const staffAllowed = !!eff && eff.plan.staffAccounts === true;
    const members = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const invites = await this.prisma.client.staffInvite.findMany({
      where: { restaurantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, role: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const courierSeats = {
      used: members.filter((m) => m.role === RestaurantRole.COURIER).length
        + invites.filter((i) => i.role === RestaurantRole.COURIER).length,
      max: eff?.plan.maxCouriers ?? 0,
    };
    return {
      staffAllowed,
      courierSeats,
      members: members.map((m) => ({
        userId: m.userId,
        role: m.role,
        email: m.user.email,
        name: m.user.name,
        // Staff accounts are disabled (data kept) while the plan does not include them.
        active: m.role === RestaurantRole.OWNER || staffAllowed,
        createdAt: m.createdAt,
      })),
      invites,
    };
  }

  async invite(restaurantId: string, invitedById: string, dto: InviteStaffDto) {
    const eff = await this.subscriptions.effectivePlan(restaurantId);
    if (!eff) {
      throw errors.forbiddenSubscription('SUBSCRIPTION_REQUIRED', 'An active or trialing subscription is required for this action');
    }
    if (!eff.plan.staffAccounts) {
      throw errors.forbiddenSubscription('STAFF_NOT_IN_PLAN', 'Your plan includes the owner account only. Upgrade to Pro to add staff accounts.');
    }
    const role = dto.role as RestaurantRole;
    const taken = await this.prisma.client.restaurantMember.count({ where: { restaurantId, role } });
    const pending = await this.prisma.client.staffInvite.count({
      where: { restaurantId, role, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
    });
    if (role === RestaurantRole.COURIER) {
      // Couriers are many per restaurant: the plan caps the count (accounts plus open invitations).
      if (taken + pending >= eff.plan.maxCouriers) throw errors.courierLimitReached();
    } else if (taken > 0 || pending > 0) {
      throw errors.inviteRoleTaken();
    }

    const already = await this.prisma.client.restaurantMember.findFirst({
      where: { restaurantId, user: { email: dto.email } },
    });
    if (already) throw errors.memberExists();

    const token = randomBytes(32).toString('hex');
    let invite;
    try {
      invite = await this.prisma.client.staffInvite.create({
        data: {
          restaurantId, email: dto.email, role, invitedById,
          tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        },
        select: { id: true, email: true, role: true, expiresAt: true },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw errors.inviteRoleTaken();
      throw e;
    }

    const restaurant = await this.prisma.client.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { name: true } });
    const inviter = await this.prisma.client.user.findUnique({ where: { id: invitedById }, select: { locale: true } });
    let emailSent = true;
    try {
      await this.mailer.sendStaffInviteEmail(dto.email, token, role, restaurant.name, inviter?.locale ?? 'ar');
    } catch (e) {
      emailSent = false;
      this.logger.warn(`Invite email failed: ${(e as Error).message}`);
    }
    return { ...invite, emailSent };
  }

  async revokeInvite(restaurantId: string, inviteId: string): Promise<void> {
    const res = await this.prisma.client.staffInvite.updateMany({
      where: { id: inviteId, restaurantId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) throw errors.memberNotFound();
  }

  async remove(restaurantId: string, targetUserId: string) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: targetUserId } },
    });
    if (!member) throw errors.memberNotFound();
    if (member.role === RestaurantRole.OWNER) {
      const owners = await this.prisma.client.restaurantMember.count({ where: { restaurantId, role: RestaurantRole.OWNER } });
      if (owners <= 1) throw errors.lastOwner();
    }
    await this.prisma.client.restaurantMember.delete({
      where: { restaurantId_userId: { restaurantId, userId: targetUserId } },
    });
  }
}
