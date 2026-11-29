import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar-EG' });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.menu-hero', { timeout: 20000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/b9-header-after-1-hero.png' });
// search filters the list
await page.locator('.menu-hero-search input').fill('كباب');
await page.waitForTimeout(700);
await page.screenshot({ path: '/downloads/b9-header-after-2-search.png' });
await page.locator('.menu-hero-search input').fill('');
await page.waitForTimeout(400);
// scroll down: sticky topbar slides in with name + cart entry
await page.mouse.wheel(0, 1100);
await page.waitForTimeout(900);
await page.screenshot({ path: '/downloads/b9-header-after-3-sticky.png' });
// add an item so the cart badge shows, then shoot the bar again
await page.locator('button[aria-label="add to cart"]').first().click();
await page.waitForTimeout(1200);
await page.mouse.wheel(0, -400);
await page.waitForTimeout(600);
await page.screenshot({ path: '/downloads/b9-header-after-4-cart.png' });
await browser.close();
console.log('after shots saved');
