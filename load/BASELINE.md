# Measured load baseline (sandbox, single node)

Numbers below are **measured**, not estimated. They come from the k6 scenarios in
`load/bench/` run against a production build of the API in this sandbox.

## What was measured, and on what

| Item | Value |
| --- | --- |
| Machine | 1 vCPU, 2 GB RAM, no swap (sandbox) |
| API | `apps/api/dist` (NODE_ENV=production), Nest + Prisma, RLS app role `menusaas_app` |
| DB | embedded PostgreSQL on the same box, same core, no network hop |
| Cache | in-process memory cache (no Redis in this run) |
| Rate limiter | in-process (no Redis) |
| Load generator | k6 v2.4.0, co-located on the same single core |
| Fixture | 1 restaurant, 3 categories, 12 products, published menu, 3.9 KB public JSON, no images |
| Trust proxy | `TRUST_PROXY=1`, clients send `X-Forwarded-For` |

Each concurrency level is a separate k6 scenario with `constant-vus` for 8 s, so
"VUs" means that many closed-loop clients (each waits for its response before
sending the next request). Latency is server latency as seen by k6 and includes
k6's own scheduling on the shared core.

## 1. Public menu read, cached (the hot path customers hit)

`GET /api/v1/public/menus/:slug`, one request per page view, cache hit.

| VUs | req/s | p50 | p95 | p99 | errors |
| --- | --- | --- | --- | --- | --- |
| 2 | 1314 | 1.2 ms | 3.2 ms | 7.4 ms | 0% |
| 4 | 1815 | 1.8 ms | 4.0 ms | 11.3 ms | 0% |
| 8 | 1920 | 3.5 ms | 7.3 ms | 17.5 ms | 0% |
| 16 | 1865 | 7.2 ms | 15.1 ms | 34.6 ms | 0% |
| 32 | 1898 | 14.6 ms | 31.2 ms | 46.9 ms | 0% |
| 64 | 1985 | 28.3 ms | 57.5 ms | 73.2 ms | 0% |

Throughput saturates at **~2,000 req/s** and stays there; latency grows linearly
with concurrency after that (Little's law), so 64 simultaneous viewers still see
p95 57 ms. No errors at any level. 86,373 requests, all 200.

## 2. Public menu read, cache miss (every request hits the DB)

Same endpoint with `PUBLIC_MENU_CACHE_TTL_MS=1`, so every request runs the full
aggregate query.

| VUs | req/s | p50 | p95 | p99 |
| --- | --- | --- | --- | --- |
| 1 | 301 | 1.0 ms | 7.8 ms | 12 ms |
| 2 | 278 | 9.4 ms | 13.4 ms | 27.6 ms |
| 4 | 216 | 21.2 ms | 28.2 ms | 48.2 ms |
| 8 | 233 | 41.6 ms | 53.3 ms | 79 ms |

**The cache is worth ~7x throughput** (2,000 req/s vs ~300 req/s) and keeps p95
under 10 ms at low concurrency.

## 3. Public order create

`POST /api/v1/public/menus/:slug/orders` (PICKUP, 1 item). Each iteration is a
distinct customer: unique `X-Forwarded-For` and unique phone, so the per-IP and
per-phone abuse caps do not distort the capacity number.

| VUs | req/s | p50 | p95 | p99 | errors |
| --- | --- | --- | --- | --- | --- |
| 4 | 90 | 40.6 ms | 63.6 ms | 90.7 ms | 0% |
| 8 | 88 | 87.3 ms | 116.1 ms | 144.4 ms | 0% |
| 16 | 90 | 178 ms | 227 ms | 246 ms | 0% |
| 32 | 93 | 344 ms | 410 ms | 448 ms | 0% |

2,887 orders written, 0 errors. On a smaller orders table (9k rows instead of
16k) the same scenario did **130 orders/s at 1-2 VUs with p95 12-19 ms**, so the
sustained rate is **~90-130 orders/s** and it drops as the orders table grows.

Abuse limits that bind before capacity does (measured, not assumed):

* 5 orders per 10 min per client IP per restaurant (requests 6-9 from one IP
  returned 429).
* 20 orders per 10 min per client IP overall.
* 3 simultaneously active orders per phone number (`MAX_ACTIVE_PER_PHONE`).

## 4. Owner dashboard page load (the weak path)

One iteration = one owner opening the restaurant overview page, which fires 4
authenticated calls: `GET /restaurants/:id`, `/analytics/orders?days=30`,
`/analytics/overview?days=30`, `/orders?limit=50`.

| Owners (VUs) | page loads/s | req/s | p50 | p95 | p99 | errors |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 7 | 28 | 55 ms | 497 ms | 529 ms | 0% |
| 2 | 7 | 28 | 90 ms | 986 ms | 1058 ms | 0% |
| 4 | 7.5 | 30 | 495 ms | 1505 ms | 2160 ms | 0% |
| 8 | 9.4 | 38 | 455 ms | 2697 ms | 3322 ms | **6.7% 500s** |
| 16 | 16 | 64 | 874 ms | 2788 ms | 3165 ms | **19.5% 500s** |

Per endpoint, all levels together:

| endpoint | p50 | p95 |
| --- | --- | --- |
| `GET /restaurants/:id` | 39 ms | 950 ms |
| `GET /analytics/overview` | 161 ms | 1605 ms |
| `GET /analytics/orders` | **1100 ms** | **2844 ms** |
| `GET /orders?limit=50` | 46 ms | 684 ms |

`analytics/orders` is the whole problem: `AnalyticsService.ordersStats` loads
every order in the window **with its items** into Node (`findMany` + nested
select) and aggregates in JavaScript. With 16k orders that is a ~1 s request on
an idle core, and 8+ concurrent owners push the transaction start past Prisma's
default `maxWait` (2 s) and return 500 (`PrismaClientKnownRequestError`).

## 5. What is and is not the bottleneck

* **DB pool size is not the limit for writes.** Peak `menusaas_app` connections
  observed: **3** (Prisma default `num_cpus * 2 + 1` on 1 vCPU). Running the order
  scenario with `connection_limit=10` gave the same ~90 orders/s and the same
  p95, with 10 connections observed.
* **Raising the pool makes the dashboard worse**, because everything competes for
  one core: at 8 owners p95 went from 2.7 s (pool 3) to 4.5 s (pool 10), and 500s
  rose from 6.7% to 14% at 16 owners.
* **The 500s are not a pool-wait timeout.** `pool_timeout=20` left them in place
  (6.8% at 8 owners, 20.2% at 16). They line up with Prisma's 2 s transaction
  `maxWait` while all pooled connections are held by slow analytics queries.
* **The real bottleneck is CPU on a single core** shared by the API, Postgres and
  k6. Every number above is a single-node, single-core number.

## 6. Cheap things to tune, in order of measured value

1. **Public menu cache (already on).** 7x throughput, p95 <10 ms at low load. Keep
   the TTL at 5 min; with Redis the same cache costs one extra round trip but
   works across instances.
2. **Rewrite `analytics/orders` as SQL aggregation** (`GROUP BY status`, `GROUP BY
   day`, `GROUP BY hour`) instead of loading 16k orders + items into Node. This is
   the single change that moves the dashboard path, and it removes the 500s.
3. **Cache the analytics endpoints for 30-60 s per restaurant.** Owners refresh
   the page far more often than the numbers change.
4. **Leave the Prisma pool at default.** Raising it does not add throughput here
   and hurts latency under load. On a multi-core box re-measure before changing.
5. **Raise Prisma's transaction `maxWait`** (a few lines, no schema change) if
   you want the dashboard to degrade to slow instead of 500 while (2) is pending.
6. **Add `(restaurantId, createdAt)` index coverage** for the order-window query
   if `EXPLAIN` shows a scan at larger volumes; not yet the dominant cost.

## 7. What these numbers are not

* Not production numbers. One vCPU, the database on the same core, and the load
  generator stealing CPU from the server. A 2-4 vCPU instance with Postgres on
  its own host will do better on writes and much better on the dashboard.
* No Redis in this run (cache and rate limiter were in-process). The menu numbers
  are therefore optimistic for a multi-instance deployment; the rate limiter is
  also per-process, which is only correct for a single instance.
* The fixture menu is 3.9 KB with no images. Real menus with images and 100+
  products will be slower on the cache-miss path and larger on the wire.
* k6 discarded response bodies, so client-side JSON parsing is not in these
  numbers.

## Reproducing

```bash
./load/bench/run.sh setup                       # migrate + seed + fixture
SLUG=<slug> TAG=menu LEVELS=2,4,8,16,32,64 HOLD=8 ./load/bench/run.sh bench menu.js
SLUG=<slug> PRODUCT=<id> TAG=orders LEVELS=4,8,16,32 HOLD=8 ./load/bench/run.sh bench orders.js
RID=<id> TOKEN=<jwt> TAG=dash LEVELS=1,2,4,8 HOLD=8 ./load/bench/run.sh bench dashboard.js
PUBLIC_MENU_CACHE_TTL_MS=1 TAG=menu-cold LEVELS=1,2,4,8 HOLD=8 ./load/bench/run.sh bench menu.js
./load/bench/run.sh ratelimit                   # single-IP order limit
```

## 8. Follow-up measured: analytics/orders as SQL + 45 s cache

`AnalyticsService.ordersStats` now aggregates in Postgres (`groupBy` for status
and type, one SQL statement each for peak hours, daily series, unique/returning
customers and top products) instead of loading every order with its items into
Node, and the payload is cached per restaurant+days for 45 s
(`ORDERS_STATS_CACHE_TTL_MS`). Response shape is unchanged.

Same scenario, same dataset (~18k orders), same sandbox, before vs after:

| owners | p95 before | p95 after | 500s before | 500s after |
| --- | --- | --- | --- | --- |
| 1 | 371 ms | 52 ms | 0% | 0% |
| 2 | 788 ms | 101 ms | 0% | 0% |
| 4 | 1573 ms | 149 ms | 0% | 0% |
| 8 | 2644 ms | 280 ms | 3.75% | 0% |
| 16 | 2788 ms | 646 ms | 19.5% | 0% |

Throughput went from ~10 to ~66 requests/s (about 4x the page loads) and the
endpoint itself from p50 866 ms / p95 2644 ms to p50 15 ms / p95 167 ms.

With the fix in place the slowest remaining calls are `analytics/overview`
(p50 106 ms, p95 588 ms) and the orders list (p50 61 ms, p95 500 ms); they were
not part of this change.
