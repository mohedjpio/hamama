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
