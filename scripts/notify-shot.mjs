// Live order notification: orders page open, order placed via API, toast + card appear.
import { chromium } from 'playwright';
const EMAIL = process.env.EMAIL, RID = process.env.RID;
const API = 'http://localhost:3001/api/v1';
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1280, height: 900 } });
await page.goto('http://localhost:3100/login');
await page.fill('input[type=email]', EMAIL); await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")'); await page.waitForURL(/dashboard/, { timeout: 15000 });
await page.goto(`http://localhost:3100/dashboard/restaurants/${RID}/orders`);
await page.waitForTimeout(2500); // let the SSE stream connect (live badge)
const live = await page.locator('text=مباشر').count();
const menu = await (await fetch(`${API}/public/menus/mtam-alnyl`)).json();
const prod = menu.menu.categories[0].products[0];
const res = await fetch(`${API}/public/menus/mtam-alnyl/orders`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ type: 'PICKUP', customerName: 'سمير عبد العال', customerPhone: '01077788899', items: [{ productId: prod.id, variantId: prod.variants[0].id, quantity: 1 }] }) });
console.log('order:', res.status, JSON.stringify(await res.json()));
try {
  await page.waitForSelector('text=طلب جديد من سمير عبد العال', { timeout: 8000 });
  console.log('toast appeared: YES');
} catch { console.log('toast appeared: NO'); }
await page.waitForTimeout(1500);
await page.screenshot({ path: '/downloads/notify-1-live-order.png' });
console.log('live badge before order:', live > 0 ? 'YES' : 'NO');
await b.close();
