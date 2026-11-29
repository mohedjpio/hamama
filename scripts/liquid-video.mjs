import { chromium } from 'playwright';
const WEB = 'http://localhost:3100';
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 414, height: 880 }, deviceScaleFactor: 2, locale: 'ar-EG',
  recordVideo: { dir: '/tmp/liquid-video', size: { width: 414, height: 880 } },
});
const page = await ctx.newPage();
await page.goto(`${WEB}/m/mtam-alnyl`);
await page.waitForTimeout(1600);
// blob sits behind the first chip
await page.screenshot({ path: '/downloads/liquid-nav-1.png' });
// tap far chips: blob stretches and springs across
await page.locator('.menu-cat-chip', { hasText: 'حلويات' }).click();
await page.waitForTimeout(220);
await page.screenshot({ path: '/downloads/liquid-nav-2-travel.png' }); // mid-travel stretch
await page.waitForTimeout(900);
await page.locator('.menu-cat-chip', { hasText: 'مشويات' }).click();
await page.waitForTimeout(900);
// scroll the menu: scroll-spy moves the blob on its own
await page.mouse.wheel(0, 1400);
await page.waitForTimeout(1100);
// fly-to-cart dot on a plain add
await page.locator('article button[aria-label="add to cart"]').first().click();
await page.waitForTimeout(300);
await page.screenshot({ path: '/downloads/fly-cart-mid.png' }); // dot mid-flight + drawer opening
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/fly-cart-done.png' });
await ctx.close();
await browser.close();
console.log('liquid video saved');
