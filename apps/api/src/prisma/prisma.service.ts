import { INestApplication, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { tenantStore } from './tenant-context';

/**
 * Tenant-scoped Prisma client (RLS app role).
 *
 * - Connects as menusaas_app (APP_DATABASE_URL), the non-superuser role the
 *   RLS policies constrain. Falls back to DATABASE_URL when unset (fresh
 *   clones, migrations, tooling).
 * - Inside withTenant(), every model delegate and raw-query helper resolves
 *   to the request's transaction, which has app.tenant_id set via SET LOCAL
 *   (set_config(..., true)), so Postgres RLS scopes the work at the DB level
 *   even if application code forgets the restaurantId filter.
 * - Nested $transaction calls inside a tenant context join the request
 *   transaction instead of opening a GUC-less pooled connection.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  /** The Prisma proxy (what the constructor returns); `this` inside a
   *  prototype getter is the raw target, which has no model delegates. */
  private readonly proxiedSelf: PrismaService;

  constructor() {
    super({
      datasources: {
        db: { url: process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL },
      },
    });
    this.proxiedSelf = this;
  }

  /**
   * Tenant-routed client: the request's transaction when a tenant context is
   * active, this client otherwise. Services use `this.prisma.client.<model>`
   * so every query of a tenant request runs under the app.tenant_id GUC.
   * (A prototype getter, not per-delegate own properties: Prisma's
   * interactive-transaction object inherits from the client instance, so own
   * delegate getters recurse infinitely.)
   */
  get client(): Prisma.TransactionClient {
    return (tenantStore.getStore()?.tx ?? this.proxiedSelf) as unknown as Prisma.TransactionClient;
  }

  /**
   * Runs fn inside one transaction with app.tenant_id set for RLS. Nested
   * calls with the same restaurant reuse the active context.
   */
  async withTenant<T>(restaurantId: string, fn: () => Promise<T>): Promise<T> {
    const existing = tenantStore.getStore();
    if (existing) {
      if (existing.restaurantId !== restaurantId) {
        throw new Error(`tenant context conflict: ${existing.restaurantId} vs ${restaurantId}`);
      }
      return fn();
    }
    const hooks: Array<() => void> = [];
    const result = await super.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${restaurantId}, true)`;
      return tenantStore.run({ tx, restaurantId, afterCommit: hooks }, fn);
    });
    for (const h of hooks) { try { h(); } catch { /* a push failure never fails the request */ } }
    return result;
  }
  /** Run fn once the active tenant transaction has committed (immediately when there is none). */
  afterCommit(fn: () => void): void {
    const ctx = tenantStore.getStore();
    if (ctx) ctx.afterCommit.push(fn);
    else fn();
  }

  override $transaction(arg: any, options?: any): Promise<any> {
    const ctx = tenantStore.getStore();
    if (ctx) {
      // Join the request-scoped tenant transaction: the delegates already
      // resolve to ctx.tx, so just run the callback / await the batch there.
      if (typeof arg === 'function') return arg(ctx.tx);
      if (Array.isArray(arg)) return Promise.all(arg);
    }
    return super.$transaction(arg, options);
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async enableShutdownHooks(app: INestApplication): Promise<void> {
    process.on('beforeExit', () => {
      void app.close();
    });
  }
}
