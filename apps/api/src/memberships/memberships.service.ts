import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, RestaurantRole } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { APP_CONFIG, AppConfig } from '../config';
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
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * The cashier's personal shift code, set by the owner/manager. Only the hash
   * is stored; nobody can read a code back out, it can only be replaced.
   */
  async setPin(restaurantId: string, userId: string, pin: string) {
    if (!/^[0-9]{4,8}$/.test(pin)) throw errors.pinInvalid();
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId } },
      select: { role: true },
    });
    if (!member) throw errors.forbiddenRole();
    if (member.role === RestaurantRole.COURIER) throw errors.forbiddenRole();
    const pinHash = await bcrypt.hash(pin, this.config.bcryptRounds);
    await this.prisma.client.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId, userId } },
      data: { pinHash },
    });
    return { ok: true };
  }

  async clearPin(restaurantId: string, userId: string) {
    // Scoped on purpose: an unconditional update threw "record not found" for a
    // user who is not a member here, which surfaced as a 500 and told the caller
    // the id was worth trying.
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId } },
      select: { userId: true },
    });
    if (!member) throw errors.memberNotFound();
    await this.prisma.client.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId, userId } },
      data: { pinHash: null },
    });
    return { ok: true };
  }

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
        phone: m.phone,
        hasPin: !!m.pinHash,
        // Staff accounts are disabled (data kept) while the plan does not include them.
        active: m.role === RestaurantRole.OWNER || staffAllowed,
        createdAt: m.createdAt,
      })),
      invites,
    };
  }

  /**
   * What a manager needs to hand out shift codes: the people who can open a
   * shift, their name, and whether a code is set. No emails, no invites, no
   * removal - the staff list itself stays with the owner.
   */
  async shiftCodes(restaurantId: string) {
    const members = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: { in: [RestaurantRole.OWNER, RestaurantRole.MANAGER, RestaurantRole.CASHIER] } },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      members: members.map((m) => ({
        userId: m.userId,
        name: m.user.name,
        role: m.role,
        hasPin: !!m.pinHash,
      })),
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
    const token = randomBytes(32).toString('hex');
    let invite;
    try {
      invite = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        // One lock per restaurant: the plan cap, the courier cap and the
        // one-account-per-role rule all count and then insert, so two
        // invitations arriving together cannot both read a count under the cap.
        await tx.$executeRaw`SELECT id FROM "Restaurant" WHERE id = ${restaurantId}::uuid FOR UPDATE`;
        const taken = await tx.restaurantMember.count({ where: { restaurantId, role } });
        const pending = await tx.staffInvite.count({
          where: { restaurantId, role, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        });
        if (role === RestaurantRole.COURIER) {
          // Couriers are many per restaurant: the plan caps the count (accounts plus open invitations).
          if (taken + pending >= eff.plan.maxCouriers) throw errors.courierLimitReached();
        } else {
          if (taken > 0 || pending > 0) throw errors.inviteRoleTaken();
          // Team members are capped by the plan, counted as accounts plus open invitations.
          await this.subscriptions.assertWithinLimitTx(tx, restaurantId, 'teamMembers');
        }

        const already = await tx.restaurantMember.findFirst({
          where: { restaurantId, user: { email: dto.email } },
        });
        if (already) throw errors.memberExists();

        return tx.staffInvite.create({
          data: {
            restaurantId, email: dto.email, role, invitedById,
            tokenHash: sha256(token), expiresAt: new Date(Date.now() + INVITE_TTL_MS),
          },
          select: { id: true, email: true, role: true, expiresAt: true },
        });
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
