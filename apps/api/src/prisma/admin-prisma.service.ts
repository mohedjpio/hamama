import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Controlled bypass client: connects with DATABASE_URL (a superuser or a
 * BYPASSRLS role in production), which Postgres RLS does not constrain.
 *
 * Use ONLY for paths that are cross-tenant by definition and are guarded by
 * their own server-side checks:
 * - membership resolution in RestaurantGuard (the authorization decision itself)
 * - public slug resolution + the wrap into a tenant context
 * - Paymob webhook processing (HMAC-verified, no request tenant)
 * - subscription lifecycle sweep (background, cross-tenant)
 * - superadmin console (PlatformAdmin-authenticated)
 * - user-scoped self reads (list my restaurants)
 * Never inject this into a tenant request path where a restaurantId from the
 * route should scope the query.
 */
@Injectable()
export class AdminPrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly proxiedSelf: AdminPrismaService;

  constructor() {
    super({ datasources: { db: { url: process.env.DATABASE_URL } } });
    this.proxiedSelf = this;
  }

  /** Same call shape as PrismaService.client; no tenant routing here. */
  get client(): Prisma.TransactionClient {
return this.proxiedSelf as unknown as Prisma.TransactionClient;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
