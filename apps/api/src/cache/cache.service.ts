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
  private readonly maxMemoryEntries =
    Number(process.env.CACHE_MEMORY_MAX_ENTRIES) || 1000;
  private redis: Redis | null;

  constructor() {
    const url = process.env.REDIS_URL;
    // Start on memory; promote to Redis only once the connection actually
    // succeeds. A dead Redis must never hang requests behind a pending
    // connection (commands queued on a connecting client can outlive the
    // caller's timeout).
    this.redis = null;
    if (url) {
      const client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
      client.connect()
        .then(() => { this.redis = client; })
        .catch((err) => {
          this.logger.warn(`Redis unavailable, using in-memory cache: ${(err as Error).message}`);
          client.disconnect();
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
    this.evictMemoryIfNeeded();
    this.memory.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  /**
   * The in-memory fallback must stay bounded: a long-lived single process
   * caching many distinct keys would otherwise grow without limit. Drops
   * expired entries first, then oldest (Map iteration is insertion-ordered).
   */
  private evictMemoryIfNeeded(): void {
    if (this.memory.size < this.maxMemoryEntries) return;
    const now = Date.now();
    for (const [k, entry] of this.memory) {
      if (entry.expiresAt < now) this.memory.delete(k);
    }
    while (this.memory.size >= this.maxMemoryEntries) {
      const oldest = this.memory.keys().next();
      if (oldest.done) break;
      this.memory.delete(oldest.value);
    }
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
