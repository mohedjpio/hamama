import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators';
import { APP_CONFIG, AppConfig } from '../../config';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: unknown }>();
    const header = req.headers.authorization ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'AUTH_TOKEN_MISSING',
        message: 'Missing bearer token',
      });
    }
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; email: string }>(token, {
        secret: this.config.jwtAccessSecret,
      });
      // A signature only says who the token was issued to, and deleting a user
      // does not revoke their token. The row is checked here, once, for every
      // authenticated request: without it a deleted user's token reached the
      // handlers, which answered 500 (/auth/me, POST /restaurants) or an empty
      // list for up to the token's 15 minutes. One indexed primary-key read per
      // request buys that.
      const user = await this.prisma.client.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, email: true },
      });
      if (!user) {
        throw new UnauthorizedException({
          statusCode: 401,
          code: 'AUTH_ACCOUNT_NOT_FOUND',
          message: 'This account no longer exists',
        });
      }
      req.user = { id: user.id, email: user.email };
      return true;
    } catch (e) {
      if (e instanceof UnauthorizedException) throw e;
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'AUTH_TOKEN_INVALID',
        message: 'Access token is invalid or expired',
      });
    }
  }
}
