# PERFORMANCE

Budgets (to be evidenced, not assumed):
- Public menu cached read p95 < 300 ms on staging hardware.
- Menu builder writes p95 < 800 ms.
- Public menu payload < 150 KB gzipped for a 100-product menu.

Phase 2 state: no load claims yet. k6 suite lands in Phase 6 (T-070);
the public read path and its cache land in Phase 3 (T-036) and will be
measured there locally with autocannon-style sampling, then formally in
Phase 6.

Design rules already applied:
- Indexes on every tenant FK and on (restaurant_id, ...) query shapes.
- Public menu will be one aggregate query + cache, no N+1.
- Analytics events buffered and aggregated daily, never written per request
  synchronously to reporting tables.
