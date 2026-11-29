import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 414, height: 880 }, deviceScaleFactor: 2, locale: 'ar-EG',
  recordVideo: { dir: '/tmp/tint-video', size: { width: 414, height: 880 } } });
const page = await ctx.newPage();
await page.goto('http://localhost:3100/m/mtam-alnyl');
await page.waitForTimeout(1500);
await page.screenshot({ path: '/downloads/thumb-glow.png' }); // list thumbnails with accent glow
// open the pizza: glow tinted by the default variant (وسط)
await page.locator('article', { hasText: 'بيتزا مشكلة' }).first().locator('button[aria-label="customize and add"]').click();
await page.waitForTimeout(800);
await page.screenshot({ path: '/downloads/glow-variant-1.png' });
// switch variant: glow re-tints
await page.getByRole('dialog').getByText('كبير').click();
await page.waitForTimeout(700);
await page.screenshot({ path: '/downloads/glow-variant-2.png' });
await ctx.close(); await browser.close();
console.log('tint video saved');
