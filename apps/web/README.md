# apps/web

The Next.js 16 app. Arabic is the default language and the layout is RTL;
English and French are translations of the same screens.

## What belongs here

- `app/` routes. `app/m/[slug]` is the public menu a customer scans;
  `app/dashboard/restaurants/[id]/...` is the owner and staff console;
  `app/admin` is the platform console.
- `components/` shared UI. `components/owner`, `components/builder` and
  `components/menu-templates` are the three big families.
- `lib/i18n/` the three dictionaries and the locale helpers.

## What does not belong here

- Business rules that decide money, permissions or state. Those live in
  `apps/api`; the web app asks, it does not decide.
- A new hardcoded currency or timezone literal. The existing ones are being
  centralised into one constants module; new code waits for it.
- A `useEffect` that fetches what a shared data layer should fetch. Screens are
  being moved onto one client; new screens use it.

## Running it

```
npm run dev:web     # 3000, expects the API on 3001
```
