import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/**
 * Cache abstraction. Uses Redis when REDIS_URL is set (dev/prod parity and
 * multi-instance safety), otherwise an in-process Map (fine for a single
 * dev instance). Invalidation is always targeted: there is deliberately no
 * flush-all method.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger('Cache');
  private readonly memory = new Map<string, CacheEntry>();
  private redis: Redis | null;

  constructor() {
    const url = process.env.REDIS_URL;
    this.redis = url
      ? new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 })
      : null;
    if (this.redis) {
      const client = this.redis;
      client.connect().catch((err) => {
        this.logger.warn(`Redis unavailable, using in-memory cache: ${(err as Error).message}`);
        client.disconnect();
        this.redis = null;
      });
    }
  }

  /** Which backend is live; surfaced by /health/ready for monitoring. */
  get backend(): 'redis' | 'memory' {
    return this.redis ? 'redis' : 'memory';
  }

  async onModuleDestroy(): Promise<void> {
    this.redis?.disconnect();
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (this.redis) {
      const raw = await this.redis.get(key);
      return raw === null ? undefined : (JSON.parse(raw) as T);
    }
    const entry = this.memory.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt < Date.now()) {
      this.memory.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  async set(key: string, value: unknown, ttlMs: number): Promise<void> {
    if (this.redis) {
      await this.redis.set(key, JSON.stringify(value), 'PX', ttlMs);
      return;
    }
    this.memory.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  async invalidate(key: string): Promise<void> {
    if (this.redis) {
      await this.redis.del(key);
      return;
    }
    this.memory.delete(key);
  }

  /** Test-only: clears everything. Never expose this over HTTP. */
  async reset(): Promise<void> {
    if (this.redis) {
      await this.redis.flushdb();
      return;
    }
    this.memory.clear();
  }

  /** For tests and observability. */
  async size(): Promise<number> {
    if (this.redis) return this.redis.dbsize();
    return this.memory.size;
  }
}

export const PUBLIC_MENU_KEY = (slug: string) => `public-menu:${slug}`;
export const PUBLIC_MENU_TTL_MS = Number(process.env.PUBLIC_MENU_CACHE_TTL_MS ?? 5 * 60 * 1000);
// Env override exists so cold-path performance can be measured (PUBLIC_MENU_CACHE_TTL_MS=1).
