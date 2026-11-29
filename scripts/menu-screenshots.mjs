import { chromium } from 'playwright';
const shots = JSON.parse(process.argv[2]);
const b = await chromium.launch();
for (const s of shots) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: s.rm ? 'reduce' : 'no-preference' });
  if (s.lang) await ctx.addCookies([{ name: 'menusaas_locale', value: s.lang, url: 'http://localhost:3100' }]);
  const p = await ctx.newPage();
  const t0 = Date.now();
  const resp = await p.goto(s.url, { waitUntil: 'networkidle' });
  const ms = Date.now() - t0;
  await p.waitForTimeout(s.wait ?? 700);
  await p.screenshot({ path: s.out, fullPage: true });
  console.log(JSON.stringify({ out: s.out, status: resp.status(), ms }));
  await ctx.close();
}
await b.close();
