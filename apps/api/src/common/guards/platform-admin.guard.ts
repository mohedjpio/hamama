import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminPrismaService } from '../../prisma/admin-prisma.service';
import { ADMIN_PERMISSION_KEY } from '../decorators';
import { errors } from '../errors';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(
    private readonly prisma: AdminPrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const user = req.user as { id: string } | undefined;
    if (!user) throw errors.platformAdminRequired();
    const admin = await this.prisma.platformAdmin.findUnique({
      where: { userId: user.id },
      include: { role: { include: { permissions: true } } },
    });
    if (!admin) throw errors.platformAdminRequired();
    const required = this.reflector.getAllAndOverride<string>(ADMIN_PERMISSION_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (required && !admin.role?.permissions.some((p) => p.action === required)) {
      throw errors.platformAdminRequired();
    }
    req.platformAdmin = admin;
    return true;
  }
}
