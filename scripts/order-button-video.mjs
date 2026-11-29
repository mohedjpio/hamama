import { chromium } from 'playwright';

const WEB = 'http://localhost:3100';
const SLUG = 'mtam-alnyl';

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 414, height: 880 },
  deviceScaleFactor: 2,
  locale: 'ar-EG',
  recordVideo: { dir: '/tmp/order-btn-video', size: { width: 414, height: 880 } },
});
const page = await ctx.newPage();

await page.goto(`${WEB}/m/${SLUG}`);
await page.waitForTimeout(1500);

// tap a plain add button: morph + cart bar pops in
const plainBtn = page.locator('article button[aria-label="add to cart"]').first();
await plainBtn.click();
await page.waitForTimeout(1200);
// close the drawer
await page.locator('div[role=dialog]').click({ position: { x: 8, y: 8 } });
await page.waitForTimeout(600);

// open the pizza options: price chip on the confirm button
await page.locator('article', { hasText: 'بيتزا مشكلة' }).first().locator('button[aria-label="customize and add"]').click();
await page.waitForTimeout(650);
await page.screenshot({ path: '/downloads/product-morph-hero.png' }); // dish risen into the glow
const modal = page.getByRole('dialog');
await modal.getByText('كبير').click();
await page.waitForTimeout(300);
await modal.getByText('جبنة زيادة').click();
await page.waitForTimeout(700);
// qty up: chip updates live
await modal.locator('button', { hasText: '+' }).last().click();
await page.waitForTimeout(700);
// confirm: morph animation (label folds, check pops), drawer opens
await modal.locator('button', { hasText: 'أضف للطلب' }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: '/downloads/order-btn-morph.png' }); // mid-morph frame
await page.waitForTimeout(1500);

// cart bar pop on another add
await page.locator('div[role=dialog]').click({ position: { x: 8, y: 8 } });
await page.waitForTimeout(400);
await page.locator('article button[aria-label="add to cart"]').nth(1).click();
await page.waitForTimeout(1200);

await ctx.close();
await browser.close();

// move the recorded video to /downloads
import { readdirSync, renameSync } from 'node:fs';
const f = readdirSync('/tmp/order-btn-video').find((x) => x.endsWith('.webm'));
renameSync(`/tmp/order-btn-video/${f}`, '/downloads/order-button-animation.webm');
console.log('video saved');
