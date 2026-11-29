import { CacheService } from '../../src/cache/cache.service';

describe('CacheService', () => {
  it('stores, hits, and invalidates a single key', () => {
    const c = new CacheService();
    c.set('k1', { a: 1 }, 60_000);
    expect(c.get('k1')).toEqual({ a: 1 });
    c.invalidate('k1');
    expect(c.get('k1')).toBeUndefined();
  });

  it('expires by TTL', async () => {
    const c = new CacheService();
    c.set('k2', 'v', 5);
    await new Promise((r) => setTimeout(r, 10));
    expect(c.get('k2')).toBeUndefined();
  });

  it('invalidation is targeted, never global', () => {
    const c = new CacheService();
    c.set('public-menu:a', 1, 60_000);
    c.set('public-menu:b', 2, 60_000);
    c.invalidate('public-menu:a');
    expect(c.get('public-menu:a')).toBeUndefined();
    expect(c.get('public-menu:b')).toBe(2);
  });
});
