import { CacheService } from '../../src/cache/cache.service';
import { RateLimitService } from '../../src/common/rate-limit/rate-limit.service';

describe('in-memory fallbacks stay bounded', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('cache evicts oldest entries past the max', async () => {
    delete process.env.REDIS_URL;
    process.env.CACHE_MEMORY_MAX_ENTRIES = '5';
    const c = new CacheService();
    for (let i = 0; i < 20; i++) await c.set(`k${i}`, i, 60_000);
    expect(await c.size()).toBeLessThanOrEqual(5);
    expect(await c.get('k19')).toBe(19);
    expect(await c.get('k0')).toBeUndefined();
  });

  it('rate limiter memory evicts past the max but still limits', async () => {
    delete process.env.REDIS_URL;
    process.env.RATE_LIMIT_MEMORY_MAX_KEYS = '5';
    const r = new RateLimitService();
    for (let i = 0; i < 50; i++) await r.allow(`ip${i}`, 3, 60_000);
    expect(((r as unknown) as { memory: Map<string, unknown> }).memory.size).toBeLessThanOrEqual(5);
    expect(await r.allow('same', 2, 60_000)).toBe(true);
    expect(await r.allow('same', 2, 60_000)).toBe(true);
    expect(await r.allow('same', 2, 60_000)).toBe(false);
  });
});
