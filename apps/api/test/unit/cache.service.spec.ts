import { CacheService } from '../../src/cache/cache.service';

describe('CacheService (in-memory fallback; Redis path covered by e2e)', () => {
  it('stores, hits, and invalidates a single key', async () => {
    const c = new CacheService();
    await c.set('k1', { a: 1 }, 60_000);
    expect(await c.get('k1')).toEqual({ a: 1 });
    await c.invalidate('k1');
    expect(await c.get('k1')).toBeUndefined();
  });

  it('expires by TTL', async () => {
    const c = new CacheService();
    await c.set('k2', 'v', 5);
    await new Promise((r) => setTimeout(r, 10));
    expect(await c.get('k2')).toBeUndefined();
  });

  it('invalidation is targeted, never global', async () => {
    const c = new CacheService();
    await c.set('public-menu:a', 1, 60_000);
    await c.set('public-menu:b', 2, 60_000);
    await c.invalidate('public-menu:a');
    expect(await c.get('public-menu:a')).toBeUndefined();
    expect(await c.get('public-menu:b')).toBe(2);
  });
});
