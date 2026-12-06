/**
 * Print-agent pairing: the code space, single use, and the throttle that guards
 * it.
 *
 * A pairing code is a bearer credential for a till: whoever sends it first gets
 * a device token for the restaurant and can read and claim its print jobs. The
 * code used to be six digits over a ten-minute window (10^6), and the only
 * throttle was an in-memory Map keyed by IP on the service, so it reset on
 * every restart and was never shared between instances.
 *
 * Now the code is 8 chars from a 32-char unambiguous alphabet (32^8 ~ 2^40) and
 * the counter lives on RateLimitService, the same store the login limit uses:
 * shared through Redis when REDIS_URL is set, in-memory fallback otherwise.
 *
 * The cross-process half of the proof needs Redis. CI sets REDIS_URL; a local
 * run without it exercises the in-memory fallback, so that assertion is gated
 * and says so in its log line instead of passing silently.
 */
import { RateLimitService } from '../../src/common/rate-limit/rate-limit.service';
import { PrintingService } from '../../src/printing/printing.service';
import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

describe('print-agent pairing (e2e)', () => {
  let t: TestApp;
  let owner = '';
  let restId = '';
  const sharedStore = Boolean(process.env.REDIS_URL);

  beforeAll(async () => {
    t = await createTestApp();
    await cleanAll(t);
    const o = await registerAndLogin(t.http, 'pair-owner@test.com', 'Pair');
    owner = o.accessToken;
    restId = (await createRestaurant(t.http, owner, 'Pair Place')).id;
    await upgradeToPro(t.prisma, restId);
  });
  afterAll(async () => { await t.app.close(); });

  beforeEach(async () => { await t.rateLimit.resetAll(); });

  async function newCode(): Promise<{ code: string; expiresAt: string }> {
    const res = await t.http.post(`/api/v1/restaurants/${restId}/print/pairings`).set('Authorization', `Bearer ${owner}`);
    expect(res.status).toBe(201);
    return res.body as { code: string; expiresAt: string };
  }

  it('the code space is far too large to guess inside its TTL', async () => {
    const { code } = await newCode();
    // eslint-disable-next-line no-console
    console.log('PAIR code =', code, 'length', code.length, 'space', `${Math.pow(32, code.length).toExponential(2)}`);
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    // no 0/O/1/I: a code gets read off a screen and typed by hand
    expect(code).not.toMatch(/[01OI]/);
  });

  it('the code is still single use and still expires in ten minutes', async () => {
    const { code, expiresAt } = await newCode();
    const ttlMs = new Date(expiresAt).getTime() - Date.now();
    // eslint-disable-next-line no-console
    console.log('PAIR ttl minutes ~', Math.round(ttlMs / 60_000));
    expect(ttlMs).toBeGreaterThan(9 * 60_000);
    expect(ttlMs).toBeLessThanOrEqual(10 * 60_000 + 5_000);

    const svc = t.app.get(RateLimitService);
    const original = svc.allow.bind(svc);
    const keys: string[] = [];
    (svc as unknown as { allow: typeof original }).allow = (key: string, limit: number, windowMs: number) => {
      keys.push(key);
      return original(key, limit, windowMs);
    };
    const first = await t.http.post('/api/v1/print-agent/pair').send({ code, name: 'Till' });
    (svc as unknown as { allow: typeof original }).allow = original;
    expect(first.status).toBe(201);
    expect(typeof first.body.deviceToken).toBe('string');
    // once the code resolves, the attempt also counts against the restaurant
    // eslint-disable-next-line no-console
    console.log('PAIR success keys', keys.join(' '));
    expect(keys.some((k) => k.includes(`print-pair:restaurant:${restId}`))).toBe(true);

    const again = await t.http.post('/api/v1/print-agent/pair').send({ code, name: 'Till2' });
    // eslint-disable-next-line no-console
    console.log('PAIR reuse ->', again.status);
    expect(again.status).not.toBe(201);
  });

  it('a lowercase code pairs, because a human typed it', async () => {
    const { code } = await newCode();
    const res = await t.http.post('/api/v1/print-agent/pair').send({ code: code.toLowerCase(), name: 'Till' });
    // eslint-disable-next-line no-console
    console.log('PAIR lowercase ->', res.status);
    expect(res.status).toBe(201);
  });

  it('the throttle no longer lives in a per-process map', () => {
    const svc = t.app.get(PrintingService) as unknown as Record<string, unknown>;
    // eslint-disable-next-line no-console
    console.log('PAIR service owns a local counter map?', svc.pairFails !== undefined);
    expect(svc.pairFails).toBeUndefined();
  });

  it('counts wrong guesses on the shared store, keyed by ip and by code', async () => {
    const svc = t.app.get(RateLimitService);
    const original = svc.allow.bind(svc);
    const keys: string[] = [];
    (svc as unknown as { allow: typeof original }).allow = (key: string, limit: number, windowMs: number) => {
      keys.push(key);
      return original(key, limit, windowMs);
    };
    try {
      for (let i = 0; i < 10; i++) {
        await t.http.post('/api/v1/print-agent/pair').send({ code: 'ZZZZZZZZ', name: 'x' });
      }
      const eleventh = await t.http.post('/api/v1/print-agent/pair').send({ code: 'ZZZZZZZY', name: 'x' });
      // eslint-disable-next-line no-console
      console.log('PAIR 11th ->', eleventh.status, '| keys', [...new Set(keys)].join(' '));
      expect(eleventh.status).toBe(429);
      expect(keys.some((k) => k.includes('print-pair:ip:'))).toBe(true);
      expect(keys.some((k) => k.includes('print-pair:code:'))).toBe(true);
    } finally {
      (svc as unknown as { allow: typeof original }).allow = original;
    }
  });

  it('the counter survives a restart when the store is shared', async () => {
    for (let i = 0; i < 10; i++) {
      await t.http.post('/api/v1/print-agent/pair').send({ code: 'ZZZZZZZZ', name: 'x' });
    }
    const t2 = await createTestApp();
    try {
      const fresh = await t2.http.post('/api/v1/print-agent/pair').send({ code: 'ZZZZZZZY', name: 'x' });
      // eslint-disable-next-line no-console
      console.log('PAIR after restart, same ip ->', fresh.status, sharedStore ? '(REDIS_URL set: shared)' : '(no REDIS_URL: in-memory fallback, cross-process half runs in CI)');
      if (sharedStore) expect(fresh.status).toBe(429);
      else expect([400, 429]).toContain(fresh.status);
    } finally {
      await t2.app.close();
    }
  });
});
