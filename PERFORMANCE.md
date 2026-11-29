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
Uncached first-hit and menu-builder write budgets remain unmeasured (the
cache hides the aggregate query under sustained load; measuring the cold
path needs a no-cache run and is noted as follow-up, not claimed).

Payload-size budget for a 100-product menu is also still unmeasured.

Design rules already applied:
- Indexes on every tenant FK and on (restaurant_id, ...) query shapes.
- Public menu will be one aggregate query + cache, no N+1.
- Analytics events buffered and aggregated daily, never written per request
  synchronously to reporting tables.
