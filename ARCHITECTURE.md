# Architecture map

Read this first when you come back to the project cold. It says what lives
where, what runs where, and which files own the money rules. It is a map, not
a tour: every claim here is one you can check in the file it names.

## What this is

One NestJS API, one Next.js web app, one PostgreSQL database. Multi-tenant:
every tenant table carries `restaurantId` and Postgres row level security
isolates them (see `docs/SECURITY.md`).

## Top-level folders

| Path | What is in it | What must not go in it |
| --- | --- | --- |
| `apps/api` | The NestJS API: controllers, services, Prisma schema and migrations, all money and shift logic. | UI code, one-off scripts. |
| `apps/web` | The Next.js 16 app: public menu pages, the dashboard, the admin console. Arabic first, RTL. | Business rules that belong on the server. |
| `apps/print-agent` | Legacy ESC/POS agent. Not the promised print path (that is the browser); kept for reference only. | New print work. |
| `scripts` | Ops scripts: database start, backup, restore, deploy, smoke, print proof. | Screenshot and video captures (deleted in the reorganisation). |
| `docs` | Project docs. `docs/README.md` says what each one is and which is current. | Anything a returning reader would take as current state when it is not. |
| `load` | k6 load and benchmark scripts. | Product code. |
| `test` | Load-test data only. The API's own tests live in `apps/api/test`. | API tests. |

Root files: `README.md` (what the product is, how to run it), this map,
`AGENTS.md` and `CLAUDE.md` (instructions for coding agents), and
`THIRD-PARTY-NOTICES.md` (licences). Everything else belongs in a folder.

## What runs where

| Piece | Runs as | Port |
| --- | --- | --- |
| API | `npm run dev:api` (Nest, watch) | 3001 |
| Web | `npm run dev:web` (Next) | 3000 |
| Database | `npm run db:start` (embedded PostgreSQL 18, data in `.embedded-postgres/`) | 5433 |
| Redis | optional; the API falls back to an in-memory cache when absent | - |
| Print | the browser's own print dialog, from the web app | - |

The API connects twice: as the owner role for schema and cross-tenant admin
reads, and as the RLS-constrained `menusaas_app` role for every tenant request.

## One request, from the till to the database

A cashier ringing up an order:

1. `apps/web/app/dashboard/restaurants/[id]/orders/page.tsx` posts to
   `POST /api/v1/restaurants/:id/orders` with the till's device id.
2. `apps/api/src/orders/orders.controller.ts` applies the role guard (cashier
   and up) and hands the request to `orders.service.ts`.
3. `orders.service.ts` resolves the open shift for that device, prices the
   order (item totals, delivery fee, discount), and writes it.
4. Every write goes through `apps/api/src/prisma/prisma.service.ts`, which sets
   `app.tenant_id` for the transaction, so Postgres row level security only
   lets that restaurant's rows through.
5. `apps/api/src/orders/order-events.service.ts` pushes the change to open
   dashboards over server-sent events.

## Where the money rules live

Read these before changing anything about prices, discounts or cash.

| Rule | File |
| --- | --- |
| Till orders: item totals, delivery fee, discount, final total | `apps/api/src/orders/orders.service.ts` |
| Customer orders: zone fee, totals, online payment state | `apps/api/src/orders/public-orders.service.ts` |
| When a table order owes nothing | `apps/api/src/orders/table-settlement.ts` |
| Shift money: collected by method and by type, drawer expectation, the three reports | `apps/api/src/shifts/shifts.service.ts` |
| Shift close and the carry-over of unpaid table orders (one transaction) | `apps/api/src/shifts/shifts.service.ts` |
| What a printed receipt shows | `apps/api/src/printing/receipt.ts` |
| Platform currency and timezone | not centralised yet: the literals are spread across the API and the web (see the inventory in the reorganisation report) |

The same price rule is currently written more than once, in the order-creation
paths above. Collapsing them into one pricing module is a known, unstarted
piece of work; until then, a change to a money rule has to be made in each
path, and the tests named in `docs/TESTING_STRATEGY.md` are the net.

## Not built yet, on purpose

- No message broker. Order events are in-process; a second API instance would
  not see them.
- Paymob is mock-only. No live card payment has ever run.
- The print agent is legacy. The browser print path is the only promised one.
