// Records the customer menu in the new "flavio" (photo cards) template:
// phone and desktop, scrolling, add to cart, and the order flow through checkout.
// Starts the API and the web server itself, kills them at the end.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SLUG = process.env.SLUG ?? 'mtam-alnkhyl-1796322080068';
const OUT = process.env.OUT ?? '/tmp/template-video';
const SHOTS = process.env.SHOTS ?? '/tmp/template-shots';
rmSync(OUT, { recursive: true, force: true });
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
mkdirSync(SHOTS, { recursive: true });

const waitFor = async (url, ms) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('server did not start: ' + url);
};

const api = spawn(process.execPath, ['dist/main.js'], {
  cwd: path.join(root, 'apps/api'),
  env: {
    ...process.env,
    API_PORT: '3001',
    DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas',
    JWT_ACCESS_SECRET: 'pw-access-secret-0123456789abcdef0123456789',
    JWT_REFRESH_SECRET: 'pw-refresh-secret-0123456789abcdef012345678',
    BCRYPT_ROUNDS: '4',
    WEB_BASE_URL: 'http://localhost:3100',
  },
  stdio: 'ignore',
});
const web = spawn(process.execPath, [path.join(root, 'node_modules/next/dist/bin/next'), 'start', '-p', '3100'], {
  cwd: path.join(root, 'apps/web'),
  env: { ...process.env, NEXT_PUBLIC_API_URL: 'http://localhost:3001/api/v1' },
  stdio: 'ignore',
});
const stop = () => { api.kill(); web.kill(); };
process.on('exit', stop);
await waitFor('http://localhost:3001/api/v1/health', 40000);
await waitFor('http://localhost:3100', 60000);
console.log('servers up');

const URL_MENU = `http://localhost:3100/m/${SLUG}?template=flavio`;
const results = {};

const record = async (name, viewport, script) => {
  const browser = await chromium.launch();
  const mobile = viewport.width < 600;
  const ctx = await browser.newContext({
    viewport,
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1,
    recordVideo: { dir: OUT, size: viewport },
  });
  await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
  const page = await ctx.newPage();
  const shot = async (label) => { await page.screenshot({ path: path.join(SHOTS, `${name}-${label}.png`) }); };
  const log = [];
  try {
    await script({ page, shot, log });
  } catch (e) {
    log.push('ERROR ' + (e && e.message ? e.message.split('\n')[0] : String(e)));
    await shot('error').catch(() => {});
  }
  const video = await page.video();
  await ctx.close();
  await browser.close();
  const p = video ? await video.path() : null;
  results[name] = { video: p, log };
  console.log(name, JSON.stringify(results[name]));
};

const scrollSteps = async (page, steps) => {
  for (const y of steps) {
    await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'smooth' }), y);
    await page.waitForTimeout(1300);
  }
};

const addOne = async (page, log) => {
  const add = page.locator('button[aria-label="add to cart"]').first();
  const custom = page.locator('button[aria-label="customize and add"]').first();
  if (await add.count()) {
    await add.click();
    log.push('added straight from the card');
    await page.waitForTimeout(1600);
    return true;
  }
  if (await custom.count()) {
    await custom.click();
    await page.waitForTimeout(1800);
    const confirm = page.getByRole('button', { name: /أضف للطلب|Add to order|Ajouter/ }).first();
    if (await confirm.count()) { await confirm.click(); log.push('added through the dish modal'); await page.waitForTimeout(1600); return true; }
    log.push('modal opened but no add button found');
    return false;
  }
  log.push('no add button on the page');
  return false;
};

await record('phone', { width: 390, height: 844 }, async ({ page, shot, log }) => {
  await page.goto(URL_MENU, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2200);
  await shot('1-top');
  await scrollSteps(page, [380, 800, 1300, 1900]);
  await shot('2-mid');
  await addOne(page, log);
  await shot('3-added');
  const cart = page.locator('button[aria-label="عرض الطلب"]').first();
  if (await page.getByRole('dialog').count()) log.push('cart opened on add');
  else if (await cart.count()) { await cart.click(); await page.waitForTimeout(1600); }
  await shot('4-cart');
  {
    const checkout = page.getByRole('button', { name: 'إتمام الطلب' }).first();
    if (await checkout.count()) {
      await checkout.click();
      await page.waitForTimeout(1800);
      await shot('5-checkout');
      const drawer = page.getByRole('dialog').first();
      const nameInput = drawer.locator('input').first();
      await nameInput.fill('منى سعيد');
      await page.waitForTimeout(700);
      await drawer.locator('input[dir=ltr]').first().fill('01099887766');
      await page.waitForTimeout(700);
      const pickup = drawer.getByRole('button', { name: 'استلام' }).first();
      if (await pickup.count()) { await pickup.click(); await page.waitForTimeout(1500); log.push('pickup chosen'); }
      await shot('6-filled');
      const confirm = drawer.getByRole('button', { name: 'أكّد الطلب' }).first();
      if (await confirm.count()) {
        await confirm.click();
        await page.waitForTimeout(4000);
        const done = await drawer.innerText().catch(() => '');
        log.push(done.includes('تم استلام طلبك') ? 'ORDER PLACED' : 'order not confirmed: ' + done.slice(0, 120));
        await shot('7-placed');
        await page.waitForTimeout(2500);
      } else { log.push('no confirm button'); }
    } else { log.push('no checkout button'); }
  }
});

await record('desktop', { width: 1440, height: 900 }, async ({ page, shot, log }) => {
  await page.goto(URL_MENU, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2200);
  await shot('1-top');
  await scrollSteps(page, [500, 1100, 1700]);
  await shot('2-mid');
  await addOne(page, log);
  await shot('3-added');
  const cart = page.locator('button[aria-label="عرض الطلب"]').first();
  if (await page.getByRole('dialog').count()) log.push('cart opened on add');
  else if (await cart.count()) { await cart.click(); await page.waitForTimeout(1600); }
  await shot('4-cart');
  const checkout = page.getByRole('button', { name: 'إتمام الطلب' }).first();
  if (await checkout.count()) { await checkout.click(); await page.waitForTimeout(2000); await shot('5-checkout'); }
  else log.push('no checkout button');
});

console.log('RESULT ' + JSON.stringify(results, null, 1));
stop();
process.exit(0);
