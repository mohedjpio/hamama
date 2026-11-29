import { Injectable } from '@nestjs/common';
import { RestaurantRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SubscriptionsService } from '../billing/subscriptions.service';
import { errors } from '../common/errors';
import { AddMemberDto, UpdateMemberRoleDto } from './dto/membership.dto';

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  async list(restaurantId: string) {
    return this.prisma.client.restaurantMember.findMany({
      where: { restaurantId },
      include: { user: { select: { id: true, email: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  async add(restaurantId: string, dto: AddMemberDto) {
    const user = await this.prisma.client.user.findUnique({ where: { email: dto.email } });
    if (!user) throw errors.userNotFound();
    await this.subscriptions.assertWithinLimit(restaurantId, 'teamMembers');
    const existing = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: user.id } },
    });
    if (existing) throw errors.memberExists();
    return this.prisma.client.restaurantMember.create({
      data: { restaurantId, userId: user.id, role: dto.role },
      include: { user: { select: { id: true, email: true, name: true } } },
    });
  }

  async updateRole(restaurantId: string, targetUserId: string, dto: UpdateMemberRoleDto) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: targetUserId } },
    });
    if (!member) throw errors.memberNotFound();
    if (member.role === RestaurantRole.OWNER && dto.role !== RestaurantRole.OWNER) {
      await this.assertNotLastOwner(restaurantId);
    }
    return this.prisma.client.restaurantMember.update({
      where: { restaurantId_userId: { restaurantId, userId: targetUserId } },
      data: { role: dto.role },
    });
  }

  async remove(restaurantId: string, targetUserId: string) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: targetUserId } },
    });
    if (!member) throw errors.memberNotFound();
    if (member.role === RestaurantRole.OWNER) {
      await this.assertNotLastOwner(restaurantId);
    }
    await this.prisma.client.restaurantMember.delete({
      where: { restaurantId_userId: { restaurantId, userId: targetUserId } },
    });
  }

  private async assertNotLastOwner(restaurantId: string): Promise<void> {
    const owners = await this.prisma.client.restaurantMember.count({
      where: { restaurantId, role: RestaurantRole.OWNER },
    });
    if (owners <= 1) throw errors.lastOwner();
  }
}
