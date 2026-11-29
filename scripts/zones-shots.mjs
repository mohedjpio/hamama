import { chromium } from 'playwright';

const API = 'http://localhost:3001/api/v1';
const WEB = 'http://localhost:3100';
const email = process.env.OWNER_EMAIL;
const rid = process.env.RID;

const login = await (await fetch(`${API}/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password: 'password123' }),
})).json();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();

// owner delivery card
await page.goto(`${WEB}/login`);
await page.fill('input[type=email]', email);
await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")');
await page.waitForURL(/dashboard/, { timeout: 15000 });
await page.goto(`${WEB}/dashboard/restaurants/${rid}`);
await page.waitForSelector('[data-testid="delivery-card"]', { timeout: 15000 });
await page.locator('[data-testid="delivery-card"]').scrollIntoViewIfNeeded();
await page.waitForTimeout(600);
await page.screenshot({ path: '/downloads/b4-owner-delivery.png' });

// customer checkout with zones
const menu = await ctx.newPage();
await menu.goto(`${WEB}/m/mtam-alnyl`);
await menu.waitForSelector('article', { timeout: 15000 });
const plain = menu.locator('button[aria-label="add to cart"]').first();
if (await plain.count()) {
  await plain.click();
  await menu.waitForSelector('div[role="dialog"]', { timeout: 8000 });
  await menu.locator('div[role="dialog"] button:has-text("+")').first().click();
} else {
  await menu.locator('button[aria-label="customize and add"]').first().click();
  await menu.waitForSelector('div[role="dialog"]', { timeout: 8000 });
  await menu.locator('div[role="dialog"] button:has-text("أضف للطلب")').click();
  await menu.locator('button[aria-label="customize and add"]').first().click();
  await menu.locator('div[role="dialog"] button:has-text("أضف للطلب")').click();
  await menu.locator('button:has-text("عرض الطلب")').click();
}
await menu.locator('div[role="dialog"] button:has-text("إتمام الطلب")').click();
const dialog = menu.locator('div[role="dialog"]');
await dialog.locator('input').first().fill('محمد حسن');
await dialog.locator('input[dir="ltr"]').fill('01012345678');
await dialog.locator('textarea').first().fill('١٥ شارع فؤاد، سموحة');
await dialog.locator('button', { hasText: 'سموحة' }).click();
await menu.waitForTimeout(700);
await menu.screenshot({ path: '/downloads/b4-checkout-zones.png' });

await browser.close();
console.log('shots saved');
