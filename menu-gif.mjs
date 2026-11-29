import { chromium } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 700 } });
await ctx.addCookies([{ name: 'menusaas_locale', value: 'ar', url: 'http://localhost:3100' }]);
const p = await ctx.newPage();
await p.goto('http://localhost:3100/m/mtam-alnyl', { waitUntil: 'networkidle' });
for (let i = 0; i < 24; i++) {
  await p.screenshot({ path: `/tmp/mframe-${String(i).padStart(2, '0')}.png` });
  await p.waitForTimeout(250);
}
await b.close();
console.log('frames done');
