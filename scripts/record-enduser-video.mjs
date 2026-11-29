import { chromium } from 'playwright';

const b = await chromium.launch();
const ctx = await b.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  recordVideo: { dir: '/tmp/menu-video', size: { width: 390, height: 844 } },
});
await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
const slow = (ms) => p.waitForTimeout(ms);
const scrollTo = async (y) => { await p.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'smooth' }), y); await slow(1400); };

// 1. Open the menu as a customer (classic template, Arabic)
await p.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'networkidle' });
await slow(1800); // entrance settles

// 2. Read the top, then scroll down slowly like a browsing customer
await scrollTo(420); await slow(600);
await scrollTo(900); await slow(600);
await scrollTo(1500); await slow(800);

// 3. Jump via a category chip (حلويات / Desserts) using the sticky nav
const chip = p.locator('.menu-cat-chip', { hasText: 'حلويات' });
if (await chip.count()) { await chip.tap(); await slow(1800); }

// 4. Open a photo full-screen (kunafa), look, close with backdrop tap
const img = p.locator('img.menu-zoomable').last();
if (await img.count()) {
  await img.tap(); await slow(1600);
  await p.mouse.click(30, 100); // backdrop corner
  await slow(900);
}

// 5. Switch language ar -> en -> fr -> ar
for (const label of ['English', 'Français', 'عربي']) {
  const btn = p.locator('button', { hasText: label }).first();
  if (await btn.count()) { await btn.tap(); await slow(1600); }
}

// 6. Back to top, then try the grid template
await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await slow(1400);
await p.goto('http://localhost:3100/m/mtam-alnyl?template=grid', { waitUntil: 'networkidle' });
await slow(1600);
await scrollTo(600); await scrollTo(1300); await slow(500);

// 7. Chalkboard (dark) template
await p.goto('http://localhost:3100/m/mtam-alnyl?template=chalkboard', { waitUntil: 'networkidle' });
await slow(1600);
await scrollTo(700); await scrollTo(1400); await slow(800);

await p.close();
await ctx.close();
await b.close();
console.log('recording done');
