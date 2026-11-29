import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 414, height: 880 }, deviceScaleFactor: 2, locale: 'ar-EG',
  recordVideo: { dir: '/tmp/blendy-video', size: { width: 414, height: 880 } } });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.blendy-hero', { timeout: 15000 });
await page.hover('.blendy-hero'); // pause autoplay for deterministic shots
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/b8-blendy-1-hero.png' });
// tap a nav word: wipe runs, slide swaps
await page.locator('.blendy-nav-item').nth(2).click();
await page.waitForTimeout(420); // mid-wipe (970ms total)
await page.screenshot({ path: '/downloads/b8-blendy-2-wipe.png' });
await page.waitForTimeout(900);
await page.screenshot({ path: '/downloads/b8-blendy-3-swapped.png' });
// arrow forward
await page.getByLabel('next product').first().click();
await page.waitForTimeout(1400);
await page.screenshot({ path: '/downloads/b8-blendy-4-next.png' });
// scroll to the list below the hero
await page.mouse.wheel(0, 900);
await page.waitForTimeout(900);
await page.screenshot({ path: '/downloads/b8-blendy-5-list.png' });
await ctx.close(); await browser.close();
console.log('blendy video saved');
