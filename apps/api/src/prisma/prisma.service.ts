import { INestApplication, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { tenantStore } from './tenant-context';

const RAW_HELPERS = ['$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe'] as const;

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
  constructor() {
    super({
      datasources: {
        db: { url: process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL },
      },
    });

    // Rebind model delegates + raw helpers through the tenant transaction when
    // one is active. Delegates are plain own properties on the instance.
    const self = this as unknown as Record<string, unknown>;
    const delegateKeys = Object.keys(self).filter(
      (k) => typeof (self[k] as { findMany?: unknown })?.findMany === 'function',
    );
    for (const key of [...delegateKeys, ...RAW_HELPERS]) {
      const base = self[key];
      Object.defineProperty(this, key, {
        configurable: true,
        get() {
          const ctx = tenantStore.getStore();
          return ctx ? (ctx.tx as unknown as Record<string, unknown>)[key] : base;
        },
      });
    }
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
    return super.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${restaurantId}, true)`;
      return tenantStore.run({ tx, restaurantId }, fn);
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
