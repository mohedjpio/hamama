import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';
import { errors } from '../errors';

/** 60 events per minute per IP on public analytics ingestion (R-6). */
@Injectable()
export class PublicEventRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimit: RateLimitService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const ip = (req.ip ?? 'unknown').toString();
    const allowed = await this.rateLimit.allow(`events:${ip}`, 60, 60 * 1000);
    if (!allowed) throw errors.tooMany();
    return true;
  }
}
