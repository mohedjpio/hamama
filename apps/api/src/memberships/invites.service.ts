import { Inject, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { Prisma, RestaurantRole } from '@prisma/client';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { APP_CONFIG, AppConfig } from '../config';
import { sha256 } from '../auth/token.service';
import { errors } from '../common/errors';
import { AcceptInviteDto } from './dto/membership.dto';

@Injectable()
export class InvitesService {
  constructor(
    private readonly adminDb: AdminPrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async load(token: string) {
    if (!token) throw errors.inviteInvalid();
    const invite = await this.adminDb.client.staffInvite.findUnique({
      where: { tokenHash: sha256(token) },
      include: { restaurant: { select: { id: true, name: true } } },
    });
    if (!invite || invite.acceptedAt || invite.revokedAt || invite.expiresAt <= new Date()) throw errors.inviteInvalid();
    return invite;
  }

  /** Re-checked at acceptance: the plan may have been downgraded since the invite. */
  private async assertPlanAllowsStaff(restaurantId: string): Promise<void> {
    const sub = await this.adminDb.client.subscription.findFirst({
      where: { restaurantId }, include: { plan: true }, orderBy: { createdAt: 'desc' },
    });
    const usable = sub && ['TRIAL', 'ACTIVE', 'PAST_DUE'].includes(sub.status);
    if (!usable || !sub.plan.staffAccounts) throw errors.staffDisabled();
  }

  async preview(token: string) {
    const invite = await this.load(token);
    const user = await this.adminDb.client.user.findUnique({ where: { email: invite.email }, select: { id: true } });
    return { restaurantName: invite.restaurant.name, role: invite.role, email: invite.email, accountExists: !!user };
  }

  async accept(dto: AcceptInviteDto) {
    const invite = await this.load(dto.token);
    const existing = await this.adminDb.client.user.findUnique({ where: { email: invite.email }, select: { id: true } });
    if (existing) throw errors.inviteLoginRequired();
    await this.assertPlanAllowsStaff(invite.restaurantId);
    const passwordHash = await bcrypt.hash(dto.password, this.config.bcryptRounds);
    try {
      await this.adminDb.$transaction(async (tx) => {
        const used = await tx.staffInvite.updateMany({
          where: { id: invite.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() },
        });
        if (used.count === 0) throw errors.inviteInvalid();
        const user = await tx.user.create({
          data: { email: invite.email, name: dto.name, passwordHash, emailVerifiedAt: new Date() },
        });
        await tx.restaurantMember.create({ data: { restaurantId: invite.restaurantId, userId: user.id, role: invite.role } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw errors.inviteRoleTaken();
      throw e;
    }
    return { email: invite.email, role: invite.role, restaurantName: invite.restaurant.name };
  }

  async claim(userId: string, token: string) {
    const invite = await this.load(token);
    const user = await this.adminDb.client.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.email.toLowerCase() !== invite.email.toLowerCase()) throw errors.inviteInvalid();
    await this.assertPlanAllowsStaff(invite.restaurantId);
    try {
      await this.adminDb.$transaction(async (tx) => {
        const used = await tx.staffInvite.updateMany({
          where: { id: invite.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() },
        });
        if (used.count === 0) throw errors.inviteInvalid();
        await tx.restaurantMember.create({ data: { restaurantId: invite.restaurantId, userId, role: invite.role as RestaurantRole } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw errors.inviteRoleTaken();
      throw e;
    }
    return { role: invite.role, restaurantId: invite.restaurantId, restaurantName: invite.restaurant.name };
  }
}
