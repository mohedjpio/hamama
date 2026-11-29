// Deployment smoke test against a running API: health, readiness, register,
// restaurant, menu content, public menu, order placement. Usage:
//   BASE_URL=http://127.0.0.1:3001 node scripts/smoke.mjs
// Exits non-zero on the first failed step and prints each step's result.
const base = (process.env.BASE_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
const api = `${base}/api/v1`;
const stamp = Date.now();

async function step(name, fn) {
  try {
    const detail = await fn();
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    console.error(`FAIL  ${name}: ${e.message}`);
    process.exit(1);
  }
}

async function req(method, path, { token, body } = {}) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 200)}`);
  return json;
}

await step('GET /health', async () => {
  const r = await req('GET', '/health');
  if (r.status !== 'ok' || r.db !== 'up') throw new Error(JSON.stringify(r));
  return `db=${r.db}`;
});

await step('GET /health/ready', async () => {
  const r = await req('GET', '/health/ready');
  if (r.status !== 'ready') throw new Error(JSON.stringify(r));
  return `db=${r.db} cache=${r.cache}`;
});

let token;
await step('POST /auth/register + /auth/login', async () => {
  await req('POST', '/auth/register', {
    body: { email: `smoke-${stamp}@example.com`, password: 'Smoke-Pass-1234', name: 'Smoke Owner' },
  });
  const r = await req('POST', '/auth/login', {
    body: { email: `smoke-${stamp}@example.com`, password: 'Smoke-Pass-1234' },
  });
  token = r.accessToken;
  if (!token) throw new Error('no accessToken in response');
});

let restaurant;
await step('POST /restaurants', async () => {
  restaurant = await req('POST', '/restaurants', {
    token, body: { name: `Smoke Bistro ${stamp}`, slug: `smoke-${stamp}` },
  });
  return `id=${restaurant.id} slug=${restaurant.slug}`;
});

let menu;
await step('POST menu + category + product', async () => {
  menu = await req('POST', `/restaurants/${restaurant.id}/menus`, { token, body: { name: 'Main' } });
  const cat = await req('POST', `/restaurants/${restaurant.id}/menus/${menu.id}/categories`, { token, body: { name: 'Mains' } });
  await req('POST', `/restaurants/${restaurant.id}/categories/${cat.id}/products`, {
    token, body: { name: 'Smoke Fries', basePrice: 50 },
  });
});

await step('POST menu publish', async () => {
  await req('POST', `/restaurants/${restaurant.id}/menus/${menu.id}/publish`, { token });
});

let productId;
await step('GET public menu by slug', async () => {
  const r = await req('GET', `/public/menus/${restaurant.slug}`);
  productId = r.menu?.categories?.[0]?.products?.[0]?.id;
  if (!productId) throw new Error('no product visible on the public menu');
  return `slug=${r.restaurant?.slug}`;
});

await step('POST public order', async () => {
  const r = await req('POST', `/public/menus/${restaurant.slug}/orders`, {
    body: {
      type: 'PICKUP', customerName: 'Smoke Customer', customerPhone: '01000000000',
      items: [{ productId, quantity: 1 }],
    },
  });
  if (!r.orderNumber) throw new Error('no orderNumber in response');
  return `order #${r.orderNumber} total=${r.total} ${r.currency}`;
});

console.log('SMOKE OK');
