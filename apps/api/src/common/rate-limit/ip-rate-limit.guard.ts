import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';
import { errors } from '../errors';

/** 30 requests per minute per IP and route on public token endpoints (reset, verify, refresh, invites). */
@Injectable()
export class IpRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimit: RateLimitService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const ip = (req.ip ?? 'unknown').toString();
    const allowed = await this.rateLimit.allow(`ip:${req.method}:${req.route?.path ?? req.path}:${ip}`, 30, 60 * 1000);
    if (!allowed) throw errors.tooMany();
    return true;
  }
}
