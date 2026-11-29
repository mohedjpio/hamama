import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const WEB = 'http://localhost:3100';
const API = 'http://localhost:3001/api/v1';
const SLUG = 'mtam-alnyl';
const RID = readFileSync('/tmp/rid.txt', 'utf8').trim();
const EMAIL = readFileSync('/tmp/owner-email.txt', 'utf8').trim();

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 414, height: 880 }, deviceScaleFactor: 2, locale: 'ar-EG' })).newPage();

// 1. menu with add buttons
await page.goto(`${WEB}/m/${SLUG}`);
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/order-01-menu.png' });

// 2. options modal on the pizza
await page.locator('article', { hasText: 'بيتزا مشكلة' }).first().locator('button[aria-label="customize and add"]').click();
await page.getByRole('dialog').getByText('كبير').click();
await page.getByRole('dialog').getByText('جبنة زيادة').click();
await page.waitForTimeout(300);
await page.screenshot({ path: '/downloads/order-02-options.png' });
await page.getByRole('dialog').locator('button', { hasText: 'أضف للطلب' }).click();
await page.waitForTimeout(400);

// add a plain item too
await page.locator('div[role=dialog]').click({ position: { x: 8, y: 8 } }); // close drawer
await page.waitForTimeout(300);
const plain = page.locator('article button[aria-label="add to cart"]').first();
await plain.click();
await page.waitForTimeout(400);

// 3. cart drawer
await page.screenshot({ path: '/downloads/order-03-cart.png' });

// 4. checkout filled
await page.getByRole('dialog').locator('button', { hasText: 'إتمام الطلب' }).click();
const drawer = page.getByRole('dialog');
await drawer.locator('input').first().fill('أحمد زبون');
await drawer.locator('input[dir=ltr]').fill('01012345678');
await drawer.locator('textarea').first().fill('١٥ شارع النيل، الدقي، الجيزة — الدور التالت');
await page.waitForTimeout(250);
await page.screenshot({ path: '/downloads/order-04-checkout.png' });

// 5. place the order -> confirmation
await drawer.locator('button', { hasText: 'أكّد الطلب' }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: '/downloads/order-05-confirmation.png' });

// 6. owner orders page
const login = await (await fetch(`${API}/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: 'password123' }),
}).then((r) => r.json()));
const ownerCtx = await browser.newContext({ viewport: { width: 1100, height: 900 }, locale: 'ar-EG' });
await ownerCtx.addInitScript((token) => localStorage.setItem('accessToken', token), login.accessToken);
const op = await ownerCtx.newPage();
await op.goto(`${WEB}/dashboard/restaurants/${RID}/orders`);
await op.waitForTimeout(1500);
await op.screenshot({ path: '/downloads/order-06-owner.png' });

// 7. confirm the order as owner
await op.locator('article', { hasText: '#1' }).locator('button', { hasText: 'تأكيد' }).click();
await op.waitForTimeout(1000);
await op.screenshot({ path: '/downloads/order-07-owner-confirmed.png' });

// 8. customer chip reflects the new status
await page.goto(`${WEB}/m/${SLUG}`);
await page.waitForTimeout(1000);
await page.locator('button', { hasText: '#1' }).click();
await page.waitForTimeout(800);
await page.screenshot({ path: '/downloads/order-08-customer-status.png' });

console.log('done');
await browser.close();
