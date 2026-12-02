import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { RateLimitService } from './rate-limit.service';
import { errors } from '../errors';

/** 120 webhook calls per minute per IP. Paymob retries are far below this. */
@Injectable()
export class WebhookRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimit: RateLimitService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const ip = (req.ip ?? 'unknown').toString();
    const allowed = await this.rateLimit.allow(`webhook:${ip}`, 120, 60 * 1000);
    if (!allowed) throw errors.tooMany();
    return true;
  }
}
