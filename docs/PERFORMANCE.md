# PERFORMANCE

Budgets (to be evidenced, not assumed):
- Public menu cached read p95 < 300 ms on staging hardware.
- Menu builder writes p95 < 800 ms.
- Public menu payload < 150 KB gzipped for a 100-product menu.

## T-070 k6 evidence (2026-11-29)

Load test: k6 v0.55.2, GET /api/v1/public/menus/:slug against the compiled
API (node dist/main.js) + real PostgreSQL 18.7, warm per-slug cache (the
production read path is cached by design, TTL 5 min). 25 VUs for 60s
(10s ramp, 40s hold, 10s down), thresholds p95 < 250 ms and errors < 1%.

Result: PASS.
- 298,816 requests, ~4,980 req/s, 0.00% failed
- http_req_duration avg 4.17 ms, p90 7.1 ms, p95 10.4 ms, max 44.9 ms
- checks 100% (298816/298816 status 200)

Budget check: cached public read p95 10.4 ms vs the 300 ms budget.

## Cold-path, write-path, payload evidence (2026-11-29)

Same harness (k6 v0.55.2, compiled API, real PostgreSQL 18.7, one machine).

Cold public read (PUBLIC_MENU_CACHE_TTL_MS=1, cache effectively bypassed;
the 1 ms window still coalesces same-millisecond hits, so the tail is the
true uncached aggregate):
- 10 VUs / 30s: 26,734 requests, 0.00% failed, ~891 req/s
- duration avg 9.39 ms, med 1.83 ms, p90 23.7 ms, p95 25.6 ms, max 72.8 ms
- vs the 300 ms budget: PASS with >10x headroom.

Menu-builder write (POST product, authenticated, real DB writes + cache
invalidation; dev starter plan cap lifted for the run):
- 10 VUs / 25s: 8,687 creates, 0.00% failed, ~347 writes/s
- duration avg 23.2 ms, p90 30.4 ms, p95 33.6 ms, max 89.2 ms
- vs the 800 ms write budget: PASS.

Payload size (100-product published menu, real descriptions):
- raw JSON 25,577 bytes; gzipped 2,954 bytes (compression middleware added
  this phase) vs the 150 KB gzipped budget: PASS at ~2% of budget.

Design rules already applied:
- Indexes on every tenant FK and on (restaurant_id, ...) query shapes.
- Public menu will be one aggregate query + cache, no N+1.
- Analytics events buffered and aggregated daily, never written per request
  synchronously to reporting tables.

## Load, stress, spike, soak (2026-11-29, hardening pass)

**Environment limits (read first).** One CPU core, 2 GB RAM. k6, the Node API,
and PostgreSQL 18.7 all share that single core, so the load generator steals
capacity from the server. API ran with no REDIS_URL (in-process cache and
rate-limit fallback). BCRYPT_ROUNDS=4 for read/write runs, 10 for the login
run. These are sandbox numbers, not production capacity numbers. Raw k6
summaries were exported per run (/tmp/k6-*-summary.json, not committed);
scripts are in `load/`.

| Scenario | Shape | Requests | req/s | avg | p95 | max | Failed |
|---|---|---|---|---|---|---|---|
| Stress, cached read | ramp 10 to 200 VUs over ~95s | 169,769 | 1,787 | 45 ms | 113 ms | 297 ms | 0 |
| Stress, cold (all cache misses, random slug, 404 expected) | ramp 10 to 100 VUs | 71,555 | 894 | 51 ms | 115 ms | 214 ms | 0 |
| Spike | 10 to 150 VUs in 5s, hold 30s, back to 10 | 174,513 | 1,745 | 33 ms | 109 ms | 2.37 s | 0 |
| Soak, cached read | 20 VUs, 60s (see limits) | 107,238 | 1,787 | 10 ms | 20 ms | 66 ms | 0 |
| Login burst (unique users, bcrypt 10) | 5 VUs, 45s, register+login | 580 | 13 | 392 ms | 545 ms | 633 ms | 0 |
| Mixed (80% read, 10% write, 10% login), 15 VUs | 70s | 11,186 | 160 | 81 ms | 511 ms | 1.23 s | 9.9% (all login 429, see below) |
| Stress re-run after fix | same as first stress | 167,864 | 1,767 | 46 ms | 116 ms | 337 ms | 0 |

**Breaking point: not found.** At 200 VUs, throughput stayed flat near
1,780 req/s and latency grew roughly linearly with queue depth (p95 113 ms).
The single core is saturated, so extra VUs only add queueing. No errors, no
timeouts, no 5xx. A real breaking point needs more hardware than this box.
Postgres connections stayed at 4 during the cold ramp (Prisma pool did not
exhaust; DB path sustained ~894 uncached req/s).

**Spike recovery.** After the 150-VU spike, latency returned to baseline
and no request failed. The 2.37 s max is a single request during the
instant ramp-up (connection burst on one core).

**Memory.** Spike/stress RSS: ~126 MB at start, ~150 MB after warmup, 156 MB
at the end of the 95s stress (about +6 MB over the final 80s, flat plateaus).
The soak run RSS sampler stayed flat at 151,464 KB for 2 minutes in the
first attempt (the attempt was killed by the tool timeout, so k6 totals
come from the shorter 60s re-run above). **Not proven:** a multi-hour soak.
Only minutes were run, so slow leaks are not ruled out.

**Mixed path and login rate limit.** In the first mixed run the write
checks failed 100% because the Starter plan caps products at 50 (HTTP
plan-limit response, correct behavior); caps were lifted in the dev DB for
the second run, where all writes returned 201. The 9.9% "failed" in the
mixed run are 429s from the auth rate limiter (10 logins per window per
IP+email) hammering one account with ~1,100 logins. The limiter is working,
not failing; k6 counts 4xx as failed. Login with real bcrypt cost 10 is
CPU-bound: ~13 requests/s (register+login pairs ~6/s) on one core, avg 392 ms.
Under a login flood the same core serves reads slower; the per-IP+email
limit does not stop a flood across many distinct emails. Put a WAF or
per-IP limit at the edge before production.

**Bottleneck found and fixed.** Both in-memory fallbacks (public-menu cache
and rate-limit counters) were unbounded Maps: many distinct slugs or
IP+email keys would grow memory without limit in a single-process
deployment. Fixed with eviction (expired first, then oldest):
`CACHE_MEMORY_MAX_ENTRIES` (default 1000) and `RATE_LIMIT_MEMORY_MAX_KEYS`
(default 10000). Covered by `test/unit/memory-bounds.spec.ts` (2 tests,
passing). The stress re-run after the fix showed no regression (table above).
With Redis configured these Maps are not used.

**Not changed, and why.** Prisma pool: default (3 connections on 1 core) was
never exhausted under 200 VUs, so no change; re-tune on bigger hardware via
`connection_limit` in DATABASE_URL. No global request timeout was added;
no hang was observed, but add a reverse-proxy timeout in production.

**Not tested.** Real Redis under load, multi-instance behavior, network
latency, TLS, runs longer than a few minutes, and load from a separate host.
