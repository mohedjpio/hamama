import { chromium } from 'playwright';

const API = 'http://localhost:3001/api/v1';
const WEB = 'http://localhost:3100';
const SLUG = 'mtam-alnyl';
const email = process.env.OWNER_EMAIL;
const rid = process.env.RID;

const token = (await (await fetch(`${API}/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password: 'password123' }),
})).json()).accessToken;
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

// a product for the order
const menu = await (await fetch(`${API}/public/menus/${SLUG}`)).json();
const product = menu.menu.categories.flatMap((c) => c.products).find((p) => p.isAvailable && p.variants.length === 0 && p.modifierGroups.length === 0);

// place a delivery order as a customer
const phone = '01012345678';
const placed = await (await fetch(`${API}/public/menus/${SLUG}/orders`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    items: [{ productId: product.id, quantity: 2 }],
    type: 'DELIVERY', customerName: 'محمد حسن', customerPhone: phone,
    customerAddress: '١٥ شارع فؤاد، سموحة',
    deliveryZoneId: menu.restaurant.deliveryZones[0].id,
  }),
})).json();
console.log('placed', JSON.stringify(placed));

// walk it to OUT_FOR_DELIVERY with a courier
const orders = await (await fetch(`${API}/restaurants/${rid}/orders`, { headers })).json();
const order = orders.find((o) => o.orderNumber === placed.orderNumber);
for (const s of ['CONFIRMED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY']) {
  const r = await fetch(`${API}/restaurants/${rid}/orders/${order.id}/status`, {
    method: 'PATCH', headers, body: JSON.stringify({ status: s }),
  });
  if (!r.ok) console.log('status fail', s, await r.text());
}
await fetch(`${API}/restaurants/${rid}/orders/${order.id}/courier`, {
  method: 'PATCH', headers, body: JSON.stringify({ name: 'كابتن سيد', phone: '01005556677' }),
});

const browser = await chromium.launch();

// 1. customer tracking (mobile-ish, since customers are on phones)
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(`${WEB}/m/${SLUG}`);
await page.evaluate(([slug, num, ph]) => {
  localStorage.setItem(`menusaas-last-order:${slug}`, JSON.stringify({ orderNumber: num, phone: ph }));
}, [SLUG, placed.orderNumber, phone]);
await page.reload();
await page.waitForSelector('text=#', { timeout: 15000 }).catch(() => {});
// open the last-order chip
await page.locator('button', { hasText: `#${placed.orderNumber}` }).first().click();
await page.waitForSelector('text=طلبك في الطريق إليك', { timeout: 10000 });
await page.waitForTimeout(500);
await page.screenshot({ path: '/downloads/b5a-tracking-customer.png' });

// 2. owner orders page with the courier editor
const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const owner = await ctx2.newPage();
await owner.goto(`${WEB}/login`);
await owner.fill('input[type=email]', email);
await owner.fill('input[type=password]', 'password123');
await owner.click('button:has-text("دخول")');
await owner.waitForURL(/dashboard/, { timeout: 15000 });
await owner.goto(`${WEB}/dashboard/restaurants/${rid}/orders`);
await owner.waitForSelector('article', { timeout: 15000 });
await owner.waitForTimeout(800);
await owner.screenshot({ path: '/downloads/b5a-owner-orders-courier.png' });

await browser.close();
console.log('shots saved');
