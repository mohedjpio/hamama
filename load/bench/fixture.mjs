// Creates (or reuses) the load-test fixture: one owner, one restaurant with a
// published menu of 12 products across 3 categories, one variant-bearing and
// one modifier-bearing product. Idempotent: re-running reuses what exists and
// just republishes. Writes ids to /tmp/load-fixture.json.
// Usage: BASE_URL=http://127.0.0.1:3001 node load/bench/fixture.mjs
import { writeFileSync } from 'node:fs';

const base = (process.env.BASE_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
const api = `${base}/api/v1`;
const SLUG = 'load-test-kitchen';
const EMAIL = 'load-owner@example.com';
const PASS = 'Load-Pass-1234';

async function req(method, path, { token, body } = {}) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

function ok(r, what) {
  if (r.status >= 400) throw new Error(`${what} -> ${r.status}: ${r.text.slice(0, 300)}`);
  return r.json;
}

const arr = (v, key) => (Array.isArray(v) ? v : v?.[key] ?? []);

// 1. Owner account (register once, then log in).
let token;
const login = await req('POST', '/auth/login', { body: { email: EMAIL, password: PASS } });
if (login.status < 300) {
  token = login.json.accessToken;
} else {
  await req('POST', '/auth/register', { body: { email: EMAIL, password: PASS, name: 'Load Owner' } });
  token = ok(await req('POST', '/auth/login', { body: { email: EMAIL, password: PASS } }), 'login').accessToken;
}

// 2. Restaurant (reuse if the fixture already exists).
const list = ok(await req('GET', '/restaurants', { token }), 'list restaurants');
const existing = arr(list, 'restaurants').map((m) => m.restaurant ?? m).find((r) => r.slug === SLUG);
const restaurant = existing ?? ok(await req('POST', '/restaurants', {
  token, body: { name: 'Load Test Kitchen', slug: SLUG },
}), 'create restaurant');
const rid = restaurant.id;

// 3. Menu (reuse the first menu, else create one).
let menus = arr(ok(await req('GET', `/restaurants/${rid}/menus`, { token }), 'list menus'), 'menus');
const menu = menus[0] ?? ok(await req('POST', `/restaurants/${rid}/menus`, {
  token, body: { name: 'Main Menu' },
}), 'create menu');

// 4. Content: only when the menu has no categories yet.
let cats = arr(ok(await req('GET', `/restaurants/${rid}/menus/${menu.id}/categories`, { token }), 'list categories'), 'categories');
if (cats.length === 0) {
  let firstProductId;
  for (const catName of ['Starters', 'Mains', 'Drinks']) {
    const cat = ok(await req('POST', `/restaurants/${rid}/menus/${menu.id}/categories`, {
      token, body: { name: catName },
    }), `category ${catName}`);
    for (let i = 0; i < 4; i++) {
      const p = ok(await req('POST', `/restaurants/${rid}/categories/${cat.id}/products`, {
        token,
        body: { name: `${catName} item ${i + 1}`, basePrice: 50 + i * 15, description: `Load fixture ${catName} ${i + 1}` },
      }), 'create product');
      if (i === 0 && catName === 'Starters') firstProductId = p.id;
      if (i === 0) {
        await req('POST', `/restaurants/${rid}/products/${p.id}/variants`, {
          token, body: { name: 'Large', price: 95 },
        });
      }
    }
  }
  const group = ok(await req('POST', `/restaurants/${rid}/modifier-groups`, {
    token, body: { name: 'Extras', minSelections: 0, maxSelections: 3 },
  }), 'modifier group');
  for (const [n, d] of [['Cheese', 10], ['Bacon', 25]]) {
    await req('POST', `/restaurants/${rid}/modifier-groups/${group.id}/options`, {
      token, body: { name: n, priceAdjustment: d },
    });
  }
  if (firstProductId) {
    await req('POST', `/restaurants/${rid}/products/${firstProductId}/modifier-groups`, {
      token, body: { groupId: group.id },
    });
  }
  cats = arr(ok(await req('GET', `/restaurants/${rid}/menus/${menu.id}/categories`, { token }), 'list categories'), 'categories');
}

// 5. Publish (tolerate "already published").
const pub0 = await req('POST', `/restaurants/${rid}/menus/${menu.id}/publish`, { token });
if (pub0.status >= 500) throw new Error(`publish -> ${pub0.status}: ${pub0.text.slice(0, 200)}`);

// 6. Public menu sanity check + product id from the public payload.
const pub = ok(await req('GET', `/public/menus/${SLUG}`), 'public menu');
const productId = pub.menu?.categories?.[0]?.products?.[0]?.id;
if (!productId) throw new Error('fixture has no public product');

writeFileSync('/tmp/load-fixture.json', JSON.stringify({
  slug: SLUG, restaurantId: rid, productId, email: EMAIL, password: PASS, token,
  cache: pub.cache ?? 'n/a',
  categories: pub.menu?.categories?.length ?? 0,
  products: (pub.menu?.categories ?? []).reduce((n, c) => n + (c.products?.length ?? 0), 0),
  menuBytes: JSON.stringify(pub).length,
}, null, 2));
console.log('fixture ready:', JSON.stringify({
  slug: SLUG, restaurantId: rid, productId,
  categories: pub.menu?.categories?.length ?? 0,
  products: (pub.menu?.categories ?? []).reduce((n, c) => n + (c.products?.length ?? 0), 0),
  menuBytes: JSON.stringify(pub).length,
}));
