import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir: '/tmp/dash-video', size: { width: 1280, height: 800 } } });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/login', { waitUntil: 'networkidle' });
await page.fill('input[type=email]', process.env.EMAIL);
await page.fill('input[type=password]', 'password123');
await page.click('button:has-text("دخول")');
await page.waitForURL(/dashboard/, { timeout: 20000 });
await page.goto(`http://localhost:3100/dashboard/restaurants/${process.env.RID}/overview`, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
// demo the search filter
await page.fill('input[aria-label]', 'طارق');
await page.waitForTimeout(1200);
await page.fill('input[aria-label]', '');
await page.waitForTimeout(800);
// switch range to 7 days
await page.click('button:has-text("٧ أيام")');
await page.waitForTimeout(1500);
await ctx.close();
await browser.close();
console.log('video done');
