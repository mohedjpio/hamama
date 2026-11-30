import { chromium } from 'playwright';
const b = await chromium.launch();

// 1. normal: entrance animations present, sticky nav sticks, lightbox works
let ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
let p = await ctx.newPage();
let bytes = 0;
p.on('response', async (r) => { try { bytes += (await r.body()).length; } catch { /* byte counting is best-effort */ } });
await p.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'networkidle' });
const anim = await p.evaluate(() => {
  const sec = document.querySelector('.menu-soul section');
  const hdr = document.querySelector('.menu-soul header');
  return { section: getComputedStyle(sec).animationName, header: getComputedStyle(hdr).animationName,
    shapes: document.querySelectorAll('.menu-soul-art .soul-shape').length };
});
console.log('motion-on:', JSON.stringify(anim));
// sticky nav: scroll down, check nav stays at top
const navInfo = await p.evaluate(async () => {
  const nav = document.querySelector('.menu-cat-nav');
  const chips = nav ? nav.querySelectorAll('.menu-cat-chip').length : 0;
  window.scrollTo(0, 1200); await new Promise(r => setTimeout(r, 400));
  return { chips, top: Math.round(nav.getBoundingClientRect().top), pos: getComputedStyle(nav).position };
});
console.log('sticky-nav:', JSON.stringify(navInfo));
await p.screenshot({ path: '/downloads/after-menu-sticky-nav.png' });
// lightbox: click a product image
const img = p.locator('.menu-soul img.menu-zoomable').first();
const hasImg = await img.count();
if (hasImg) {
  await img.click(); await p.waitForTimeout(400);
  const lb = await p.evaluate(() => { const l = document.querySelector('.menu-lightbox'); return l ? getComputedStyle(l).display : null; });
  await p.screenshot({ path: '/downloads/after-menu-lightbox.png' });
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  const gone = await p.evaluate(() => !document.querySelector('.menu-lightbox'));
  console.log('lightbox:', JSON.stringify({ opened: lb, escClosed: gone }));
} else console.log('lightbox: NO PRODUCT IMAGE FOUND');
await ctx.close();

// 2. reduced motion: everything static but art still present
ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
p = await ctx.newPage();
await p.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'networkidle' });
const rm = await p.evaluate(() => {
  const sec = document.querySelector('.menu-soul section');
  const shape = document.querySelector('.menu-soul-art .soul-shape');
  return { sectionAnim: getComputedStyle(sec).animationName,
    shapeAnim: getComputedStyle(shape).animationName,
    shapes: document.querySelectorAll('.menu-soul-art .soul-shape').length,
    scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior };
});
console.log('reduced-motion:', JSON.stringify(rm));
await ctx.close();
console.log('transfer-bytes:', bytes);
await b.close();
