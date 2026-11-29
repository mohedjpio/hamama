import { chromium } from 'playwright';
const EMAIL = process.env.DEMO_EMAIL, RID = process.env.DEMO_RID;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.5, locale: 'ar-EG',
  recordVideo: { dir: '/tmp/preview-video', size: { width: 1280, height: 900 } } });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/login');
await page.fill('input[type=email]', EMAIL);
await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")');
await page.waitForURL(/dashboard/, { timeout: 15000 });
await page.goto(`http://localhost:3100/dashboard/restaurants/${RID}`);
await page.waitForSelector('.ob-orbit-card, .ob-slider-track', { timeout: 20000 });
// scroll the design section into view
await page.locator('text=دائري 3D').first().scrollIntoViewIfNeeded();
await page.waitForTimeout(2500);
await page.screenshot({ path: '/downloads/preview-1-strip.png' });
// wait for orbit auto-rotate (4.5s) and slider auto-advance (3s)
await page.waitForTimeout(4500);
await page.screenshot({ path: '/downloads/preview-2-moved.png' });
await page.waitForTimeout(3000);
await page.screenshot({ path: '/downloads/preview-3-moved.png' });
await ctx.close(); await browser.close();
console.log('preview video saved');
