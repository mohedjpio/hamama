// Render the real check through the real dashboard and save what the browser
// would send to the printer, as an 80mm PDF.
import { chromium } from 'playwright';

const API = 'http://localhost:3101/api/v1';
const WEB = 'http://localhost:3100';
const RID = '0a14a384-4f40-4deb-8b1b-afe82e3b14e4';
const CAT = '53fff6ad-fdf8-4bf0-bf10-6644cbd9c5c4';

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ar-EG' });
const page = await ctx.newPage();
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

await page.goto(WEB + '/login', { waitUntil: 'domcontentloaded' });
const token = await page.evaluate(async ([api]) => {
  const r = await fetch(api + '/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'prod.proof@hamama.test', password: 'password123' }),
  });
  if (!r.ok) throw new Error(`login failed ${r.status} ${await r.text()}`);
  const j = await r.json();
  localStorage.setItem('accessToken', j.accessToken);
  localStorage.setItem('refreshToken', j.refreshToken);
  localStorage.setItem('userEmail', j.user.email);
  return j.accessToken;
}, [API]);

const order = await page.evaluate(async ([api, token, rid, cat, known]) => {
  const H = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
  const call = async (method, path, body) => {
    const r = await fetch(api + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text();
    if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${t}`);
    return t ? JSON.parse(t) : null;
  };
  // Two more dishes so the slip carries more than one line.
  const products = { ...known };
  const wanted = [{ name: 'شاي بالنعناع', basePrice: 20 }, { name: 'كرواسون بالزبدة', basePrice: 35 }];
  for (const w of wanted) {
    if (!products[w.name]) {
      const made = await call('POST', `/restaurants/${rid}/categories/${cat}/products`, w);
      products[w.name] = made.id ?? made.product?.id;
    }
  }
  const items = [
    { productId: products['قهوة تركي'], quantity: 2 },
    { productId: products['شاي بالنعناع'], quantity: 1 },
    { productId: products['كرواسون بالزبدة'], quantity: 1 },
  ];
  const created = await call('POST', `/restaurants/${rid}/orders`, {
    type: 'PICKUP', customerName: 'أحمد محمود', customerPhone: '01001234567', items,
  });
  const id = created.id ?? created.order?.id;
  // The till's discount gate needs the restaurant's edit password to exist at
  // all (the owner is not asked to type it, but the lock must be configured).
  await call('PUT', `/restaurants/${rid}/order-edit-password`, { password: 'proof-edit-pass' }).catch(() => null);
  const discounted = await call('POST', `/restaurants/${rid}/orders/${id}/discount`, {
    kind: 'PERCENT', value: 10, reason: 'print proof', editPassword: 'proof-edit-pass',
  });
  return { id, orderNumber: created.orderNumber ?? created.order?.orderNumber, discounted: discounted?.total ?? discounted?.order?.total, created };
}, [API, token, RID, CAT, JSON.parse(process.env.PROOF_PRODUCTS ?? '{}')]);

await page.goto(`${WEB}/dashboard/restaurants/${RID}/orders`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('text=#' + order.orderNumber, { timeout: 30000 });

// Replace window.print so the run does not open a dialog; the app still takes
// its normal path: render the check, size the page from the slip, call print.
await page.evaluate(() => {
  window.__printCalls = 0;
  window.print = () => { window.__printCalls += 1; };
});
const printButtons = page.getByRole('button', { name: /🖨/ });
const count = await printButtons.count();
let clicked = false;
for (let i = 0; i < count; i++) {
  const b = printButtons.nth(i);
  const text = await b.evaluate((el) => {
    let p = el;
    for (let k = 0; k < 6 && p; k++) { if ((p.textContent ?? '').includes('#')) return p.textContent; p = p.parentElement; }
    return '';
  });
  if (text.includes('#' + order.orderNumber)) { await b.click(); clicked = true; break; }
}
if (!clicked) throw new Error(`no print button for order #${order.orderNumber}`);

await page.waitForSelector('.receipt-root', { state: 'attached', timeout: 15000 });
await page.waitForFunction(() => [...document.querySelectorAll('style')].some((s) => (s.textContent ?? '').includes('@page')), null, { timeout: 10000 });

// A browser lays a print job out at the paper width, not at the window width:
// 80mm is 302 CSS px at 96dpi. Without this the sheet is positioned against the
// 1280px screen layout and lands outside the 80mm page.
await page.setViewportSize({ width: 302, height: 1000 });
await page.emulateMedia({ media: 'print' });
// The dashboard fades its content in (filter + opacity on an ancestor). Chromium
// rasterises any printed subtree that sits under a CSS filter, and mid-animation
// it would also be faded, so wait for the transition to settle first.
await page.waitForFunction(() => {
  let el = document.querySelector('.receipt-root');
  while (el) {
    const cs = getComputedStyle(el);
    if (cs.filter !== 'none' || cs.opacity !== '1') return false;
    el = el.parentElement;
  }
  return true;
}, null, { timeout: 10000 });
await page.waitForTimeout(200);

const geometry = await page.evaluate(() => {
  const root = document.querySelector('.receipt-root');
  const r = root.getBoundingClientRect();
  const pageCss = [...document.querySelectorAll('style')].map((s) => s.textContent).find((t) => t.includes('@page'));
  const overflow = [];
  for (const el of root.querySelectorAll('*')) {
    const b = el.getBoundingClientRect();
    if (b.width > 0 && (b.left < r.left - 0.5 || b.right > r.right + 0.5)) {
      overflow.push({ tag: el.tagName, text: (el.textContent ?? '').slice(0, 40), left: +(b.left - r.left).toFixed(1), right: +(b.right - r.right).toFixed(1) });
    }
  }
  return {
    pageCss,
    rootLeftPx: +r.left.toFixed(1),
    rootWidthPx: +r.width.toFixed(1),
    rootHeightPx: +r.height.toFixed(1),
    rootWidthMm: +(r.width / (96 / 25.4)).toFixed(1),
    rootHeightMm: +(r.height / (96 / 25.4)).toFixed(1),
    scrollWidth: root.scrollWidth,
    clientWidth: root.clientWidth,
    overflow: overflow.slice(0, 6),
    printCalls: window.__printCalls,
    text: root.textContent,
  };
});

// printBackground stays off: that is Chrome's default for the print dialog, so
// this is the ink the printer gets (the cream page background does not print).
await page.pdf({ path: '/downloads/receipt-80mm.pdf', preferCSSPageSize: true, printBackground: false });
await page.screenshot({ path: '/downloads/receipt-print-preview.png', fullPage: false });

console.log(JSON.stringify({ order: { id: order.id, orderNumber: order.orderNumber }, geometry, consoleErrors }, null, 2));
await browser.close();
