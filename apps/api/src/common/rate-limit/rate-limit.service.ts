import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

/**
 * Sliding-window-ish rate limiting via Redis INCR+PEXPIRE, with an
 * in-memory fallback. Fails closed to in-memory, never open.
 */
@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly memory = new Map<string, { count: number; resetAt: number }>();
  private redis: Redis | null;

  constructor() {
    const url = process.env.REDIS_URL;
    this.redis = url
      ? new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 })
      : null;
    if (this.redis) {
      const client = this.redis;
      client.connect().catch(() => {
        client.disconnect();
        this.redis = null;
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.redis?.disconnect();
  }

  /** Test-only: clears every rate-limit key. */
  async resetAll(): Promise<void> {
    if (this.redis) {
      let cursor = '0';
      do {
        const [next, keys] = await this.redis.scan(cursor, 'MATCH', 'ratelimit:*', 'COUNT', 200);
        cursor = next;
        if (keys.length) await this.redis.del(...keys);
      } while (cursor !== '0');
      return;
    }
    this.memory.clear();
  }

  /** Returns true when the action is allowed, false when limited. */
  async allow(key: string, limit: number, windowMs: number): Promise<boolean> {
    return (await this.consume(key, limit, windowMs)).allowed;
  }

  /**
   * Same check as allow(), but also returns the count this request brought the
   * window to, so a tripped cap can say how far over it went in the log.
   */
  async consume(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; count: number }> {
    const namespaced = `ratelimit:${key}`;
    if (this.redis) {
      const count = await this.redis.incr(namespaced);
      if (count === 1) await this.redis.pexpire(namespaced, windowMs);
      return { allowed: count <= limit, count };
    }
    const now = Date.now();
    const entry = this.memory.get(namespaced);
    if (!entry || entry.resetAt < now) {
      this.evictMemoryIfNeeded(now);
      this.memory.set(namespaced, { count: 1, resetAt: now + windowMs });
      return { allowed: 1 <= limit, count: 1 };
    }
    entry.count += 1;
    return { allowed: entry.count <= limit, count: entry.count };
  }

  /**
   * Keep the in-memory fallback bounded: distinct rate-limit keys (one per
   * IP/email pair) would otherwise accumulate for the life of the process.
   * Drops expired windows first, then oldest (insertion-ordered Map).
   */
  private readonly maxMemoryKeys =
    Number(process.env.RATE_LIMIT_MEMORY_MAX_KEYS) || 10000;

  private evictMemoryIfNeeded(now: number): void {
    if (this.memory.size < this.maxMemoryKeys) return;
    for (const [k, entry] of this.memory) {
      if (entry.resetAt < now) this.memory.delete(k);
    }
    while (this.memory.size >= this.maxMemoryKeys) {
      const oldest = this.memory.keys().next();
      if (oldest.done) break;
      this.memory.delete(oldest.value);
    }
  }
}
