import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';

/**
 * Request-scoped tenant context. When set, every Prisma model delegate and
 * raw-query helper on PrismaService resolves to this transaction client, so
 * all queries of the request run inside one transaction whose
 * app.tenant_id GUC scopes Postgres RLS to this restaurant.
 */
export interface TenantContext {
  tx: Prisma.TransactionClient;
  restaurantId: string;
  /** Run after the request transaction commits (e.g. live pushes that clients answer with a refetch). */
  afterCommit: Array<() => void>;
}

export const tenantStore = new AsyncLocalStorage<TenantContext>();
