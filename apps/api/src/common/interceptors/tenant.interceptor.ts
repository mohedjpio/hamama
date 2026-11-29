import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';

// NestJS marks @Sse() handlers with this metadata key (not exported publicly).
const SSE_METADATA_KEY = '__sse__';

/**
 * Wraps every tenant-scoped request (routes with :restaurantId, which all sit
 * behind RestaurantGuard) in one transaction that sets the app.tenant_id GUC,
 * so Postgres RLS scopes every query of the request to that restaurant at the
 * DB level. Guards run before interceptors, so the membership check has
 * already authorized the restaurantId by the time this opens the context.
 *
 * SSE handlers get their context only around handler creation (the stream
 * itself does in-memory work; no query runs after the response opens).
 */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const req = ctx.switchToHttp().getRequest();
    const restaurantId = req.params?.restaurantId as string | undefined;
    if (!restaurantId) return next.handle();

    const isSse = !!this.reflector.getAllAndOverride<boolean>(SSE_METADATA_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);

    if (isSse) {
      let created: Observable<unknown> | null = null;
      await this.prisma.withTenant(restaurantId, async () => {
        created = next.handle();
      });
      return created as unknown as Observable<unknown>;
    }

    return new Observable<unknown>((subscriber) => {
      this.prisma
        .withTenant(restaurantId, async () => {
          await new Promise<void>((resolve, reject) => {
            next.handle().subscribe({
              next: (v) => subscriber.next(v),
              error: (e) => {
                subscriber.error(e);
                reject(e);
              },
              complete: () => {
                subscriber.complete();
                resolve();
              },
            });
          });
        })
        .catch((err) => {
          // withTenant rejected before/around streaming (e.g. tx failure).
          subscriber.error(err);
        });
    });
  }
}
