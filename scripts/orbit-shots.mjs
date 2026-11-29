import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 414, height: 880 }, deviceScaleFactor: 2, locale: 'ar-EG',
  recordVideo: { dir: '/tmp/orbit-video', size: { width: 414, height: 880 } } });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/m/mtam-alnyl');
await page.waitForTimeout(1800);
await page.screenshot({ path: '/downloads/orbit-1-front.png' });
// tap a side card: ring rotates
await page.locator('.ob-orbit-card').nth(2).click();
await page.waitForTimeout(300);
await page.screenshot({ path: '/downloads/orbit-2-rotating.png' }); // mid-rotation
await page.waitForTimeout(800);
await page.screenshot({ path: '/downloads/orbit-3-rotated.png' });
// next arrow twice
await page.getByLabel('next product').first().click();
await page.waitForTimeout(700);
await page.getByLabel('next product').first().click();
await page.waitForTimeout(900);
// scroll to the second carousel (another category) to show per-category rings
await page.mouse.wheel(0, 900);
await page.waitForTimeout(1200);
await page.screenshot({ path: '/downloads/orbit-4-second.png' });
// add from the front card: morph + fly dot + drawer
await page.locator('.ob-orbit-card[aria-hidden="false"] button[aria-label="add to cart"]').first().click();
await page.waitForTimeout(1000);
await page.screenshot({ path: '/downloads/orbit-5-added.png' });
await ctx.close(); await browser.close();
console.log('orbit video saved');
