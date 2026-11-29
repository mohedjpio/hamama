import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';
import { errors } from '../errors';

/** 10 attempts per 10 minutes per IP+email on sensitive auth endpoints. */
@Injectable()
export class AuthRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimit: RateLimitService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const ip = (req.ip ?? 'unknown').toString();
    const email = (req.body?.email ?? 'unknown').toString().toLowerCase();
    const allowed = await this.rateLimit.allow(
      `auth:${req.route?.path ?? req.path}:${ip}:${email}`,
      10,
      10 * 60 * 1000,
    );
    if (!allowed) throw errors.tooMany();
    return true;
  }
}
