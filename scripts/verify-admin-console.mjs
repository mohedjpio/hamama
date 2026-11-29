import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
const out = {};

await p.goto('http://localhost:3100/login');
await p.fill('input[type=email]', 'admin-demo@menusaas.dev');
await p.fill('input[type=password]', 'password123');
await p.click('button:has-text("دخول")');
await p.waitForURL('**/dashboard', { timeout: 10000 });
out.login = 'dashboard reached';

await p.goto('http://localhost:3100/admin');
await p.waitForTimeout(2000);
await p.screenshot({ path: '/downloads/admin-01-overview.png', fullPage: true });
out.overview = await p.locator('body').innerText().then(t => t.includes('مطعم النيل') ? 'restaurant listed' : 'MISSING restaurant');

// suspend the demo restaurant
const suspendBtn = p.locator('tr', { hasText: 'مطعم النيل' }).locator('button').first();
await suspendBtn.click(); await p.waitForTimeout(1500);
await p.screenshot({ path: '/downloads/admin-02-suspended.png', fullPage: false });
const rowText = await p.locator('tr', { hasText: 'مطعم النيل' }).innerText();
out.suspend = rowText;

// public menu should be blocked now? check what customer sees
const pub = await p.request.get('http://localhost:3001/api/v1/public/menus/mtam-alnyl');
out.publicAfterSuspend = pub.status();

// unsuspend
const unsuspendBtn = p.locator('tr', { hasText: 'مطعم النيل' }).locator('button').first();
await unsuspendBtn.click(); await p.waitForTimeout(1500);
const pub2 = await p.request.get('http://localhost:3001/api/v1/public/menus/mtam-alnyl');
out.publicAfterUnsuspend = pub2.status();

// create a coupon
const codeInput = p.locator('input').filter({ hasNot: p.locator('[type=number]') });
await p.locator('form input').first().fill('AHLAN25');
await p.locator('form input[type=number]').first().fill('25');
await p.locator('section:has(input[placeholder="CODE"]) form button').click();
await p.waitForTimeout(1500);
out.couponCreated = await p.locator('body').innerText().then(t => t.includes('AHLAN25') ? 'visible in list' : 'MISSING');
await p.screenshot({ path: '/downloads/admin-03-coupon.png', fullPage: false });

// audit log + users section (scroll)
await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await p.waitForTimeout(800);
await p.screenshot({ path: '/downloads/admin-04-users-audit.png', fullPage: false });
const body = await p.locator('body').innerText();
out.auditHasSuspend = /suspend|تعليق|إيقاف/i.test(body);
out.usersListed = body.includes('admin-demo@menusaas.dev') || body.includes('tri-');
console.log(JSON.stringify(out, null, 1));
await b.close();
