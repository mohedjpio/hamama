import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ar-EG' });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.blendy-hero', { timeout: 20000 });
await page.hover('.blendy-hero');
await page.waitForTimeout(1000);
await page.locator('.blendy-nav-item').nth(2).click();
await page.waitForTimeout(430); // panel fully covering mid-wipe
await page.screenshot({ path: '/downloads/b9-blendy-wipe-identity.png' });
await browser.close();
console.log('wipe identity shot saved');
