import { test, chromium, type APIRequestContext } from '@playwright/test';
import { mkdirSync } from 'node:fs';

// Visual evidence pass. Only runs with SHOTS=<output dir>; VIDEO=1 also records a walkthrough.
const API = 'http://localhost:3001/api/v1';
const OUT = process.env.SHOTS ?? '';

async function seed(request: APIRequestContext) {
  const email = `pw-shot-${Date.now()}@test.com`;
  await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'Shot' } });
  const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  const headers = { authorization: `Bearer ${login.accessToken}` };
  const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم التصوير ${Date.now()}` } })).json();
  const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
  const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  let pid = '';
  for (let i = 0; i < 8; i++) {
    const p = await (await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: `طبق ${i}`, basePrice: 40 + i } })).json();
    pid = p.id;
  }
  await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
  for (let i = 0; i < 4; i++) await request.post(`${API}/public/menus/${rest.slug}/orders`, { data: { type: 'PICKUP', customerName: `زبون ${i}`, customerPhone: `0109778100${i}`, items: [{ productId: pid, quantity: 1 + i }] } });
  return { login, rest };
}

test('visual pass', async ({ request }) => {
  test.skip(!OUT, 'SHOTS only');
  test.setTimeout(110000);
  mkdirSync(OUT, { recursive: true });
  const { login, rest } = await seed(request);
  const browser = await chromium.launch();
  const sizes = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } } as const;
  for (const [vp, size] of Object.entries(sizes)) {
    const ctx = await browser.newContext({ viewport: size, isMobile: vp === 'mobile', hasTouch: vp === 'mobile',
      ...(process.env.VIDEO ? { recordVideo: { dir: `${OUT}/video-${vp}`, size } } : {}) });
    await ctx.addInitScript(([a, r]) => { try { localStorage.setItem('accessToken', a); document.cookie = 'accessToken=' + a + '; path=/; samesite=lax'; localStorage.setItem('refreshToken', r); } catch { /* storage unavailable */ } }, [login.accessToken, login.refreshToken]);
    const page = await ctx.newPage();
    const pages: [string, string][] = [['landing', '/'], ['login', '/login'], ['menu', `/m/${rest.slug}`], ['dashboard', `/dashboard/restaurants/${rest.id}/overview`]];
    for (const [name, path] of pages) {
      await page.goto('http://localhost:3100' + path);
      await page.waitForTimeout(2200);
      await page.screenshot({ path: `${OUT}/${name}-${vp}.png` });
      if (process.env.VIDEO) {
        for (let y = 1; y <= 3; y++) { await page.mouse.wheel(0, size.height * 0.7); await page.waitForTimeout(700); }
        await page.waitForTimeout(500);
      }
      const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(`${name}-${vp} horizontal overflow px: ${sw}`);
    }
    await ctx.close();
  }
  await browser.close();
});
