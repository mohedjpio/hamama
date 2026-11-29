import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { errors } from '../errors';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const user = req.user as { id: string } | undefined;
    if (!user) throw errors.platformAdminRequired();
    const admin = await this.prisma.platformAdmin.findUnique({ where: { userId: user.id } });
    if (!admin) throw errors.platformAdminRequired();
    req.platformAdmin = admin;
    return true;
  }
}
