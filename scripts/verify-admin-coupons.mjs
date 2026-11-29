import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
await p.goto('http://localhost:3100/login');
await p.fill('input[type=email]', 'admin-demo@menusaas.dev');
await p.fill('input[type=password]', 'password123');
await p.click('button:has-text("دخول")');
await p.waitForURL('**/dashboard');
await p.goto('http://localhost:3100/admin');
await p.waitForTimeout(1800);

// existing AHLAN25 (created via API) must be listed
const listed = await p.locator('li', { hasText: 'AHLAN25' }).count();
// create a second coupon through the real form (placeholder-scoped selectors)
await p.locator('input[placeholder="CODE"]').fill('RAMADAN10');
await p.locator('input[type="number"]').first().fill('10');
await p.locator('section:has(input[placeholder="CODE"]) form button').click();
await p.waitForTimeout(1500);
const created = await p.locator('li', { hasText: 'RAMADAN10' }).count();
// deactivate it via its row button
await p.locator('li', { hasText: 'RAMADAN10' }).locator('button').click();
await p.waitForTimeout(1500);
const rowText = await p.locator('li', { hasText: 'RAMADAN10' }).innerText();
await p.screenshot({ path: '/downloads/admin-05-coupons-final.png', fullPage: false });
console.log(JSON.stringify({ listedAHLAN25: listed, createdRAMADAN10: created, rowAfterDeactivate: rowText }));
await b.close();
