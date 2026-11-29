import { Injectable } from '@nestjs/common';

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/**
 * In-process cache with per-key TTL and explicit per-key invalidation.
 * Phase 4 swaps this for Redis behind the same interface (see TASKS T-054).
 * Never exposes a flush-all: invalidation is always targeted (one restaurant).
 */
@Injectable()
export class CacheService {
  private readonly store = new Map<string, CacheEntry>();

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set(key: string, value: unknown, ttlMs: number): void {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  /** For tests and observability. */
  size(): number {
    return this.store.size;
  }
}

export const PUBLIC_MENU_KEY = (slug: string) => `public-menu:${slug}`;
export const PUBLIC_MENU_TTL_MS = 5 * 60 * 1000;
