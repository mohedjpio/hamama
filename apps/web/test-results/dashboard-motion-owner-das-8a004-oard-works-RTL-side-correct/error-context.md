# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: dashboard-motion.spec.ts >> owner dashboard motion (real browser + real API + real DB) >> sidebar rail: collapses to icons, expands back, persists, tooltip shows, keyboard works, RTL side correct
- Location: e2e/dashboard-motion.spec.ts:76:3

# Error details

```
Error: expect(locator).toHaveAttribute(expected) failed

Locator:  locator('.oside-upgrade')
Expected: "/pricing"
Received: "/dashboard/restaurants/2a4a7d1e-4df4-4bdc-84c8-ee3cec40dd33/billing"
Timeout:  5000ms

Call log:
  - Expect "toHaveAttribute" locator('.oside-upgrade') with timeout 5000ms
  - waiting for locator('.oside-upgrade')
    14 × locator resolved to <a class="oside-upgrade" data-tip="ترقية الخطة" href="/dashboard/restaurants/2a4a7d1e-4df4-4bdc-84c8-ee3cec40dd33/billing">…</a>
       - unexpected value "/dashboard/restaurants/2a4a7d1e-4df4-4bdc-84c8-ee3cec40dd33/billing"

```

```yaml
- link "ترقية الخطة":
  - /url: /dashboard/restaurants/2a4a7d1e-4df4-4bdc-84c8-ee3cec40dd33/billing
```

# Test source

```ts
  5   | 
  6   | test.describe('owner dashboard motion (real browser + real API + real DB)', () => {
  7   |   const email = `pw-dmotion-${Date.now()}@test.com`;
  8   |   let restaurantId = '';
  9   | 
  10  |   test.beforeAll(async ({ request }) => {
  11  |     await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Motion' } });
  12  |     const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
  13  |     const headers = { authorization: `Bearer ${login.accessToken}` };
  14  |     const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الحركة ${Date.now()}` } })).json();
  15  |     restaurantId = rest.id;
  16  |     const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
  17  |     const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
  18  |     const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'كبدة', basePrice: 60 } })).json();
  19  |     await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers });
  20  |     for (const [name, phone, qty] of [['زبون ١', '01097760001', 1], ['زبون ١', '01097760001', 2], ['زبون ٢', '01097760002', 3], ['زبون ٣', '01097760003', 2]] as const) {
  21  |       await request.post(`${API}/public/menus/${rest.slug}/orders`, {
  22  |         data: { type: 'PICKUP', customerName: name, customerPhone: phone, items: [{ productId: prod.id, quantity: qty }] },
  23  |       });
  24  |     }
  25  |   });
  26  | 
  27  |   async function login(page: Page) {
  28  |     await page.goto('/login');
  29  |     await page.fill('input[type=email]', email);
  30  |     await page.fill('input[type=password]', 'password123');
  31  |     await page.click('.af-submit');
  32  |     await page.waitForURL(/dashboard/, { timeout: 15000 });
  33  |   }
  34  | 
  35  |   test('first view plays the splash once per session; cards enter staggered; numbers count up to the real values', async ({ page }) => {
  36  |     await login(page);
  37  |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
  38  |     await expect(page.locator('.dsplash')).toBeVisible();
  39  |     expect(await page.locator('.dsplash').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  40  |     // staggered: later cards have a larger animation delay than earlier ones
  41  |     await expect(page.locator('.kpi').first()).toBeAttached();
  42  |     const delays = await page.locator('.kpi').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).animationDelay)));
  43  |     expect(delays[3]).toBeGreaterThan(delays[0]);
  44  |     expect(await page.locator('.o-bar').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('o-bar-grow');
  45  |     // count-up ends on the real revenue (4 orders = 480) and the splash is gone
  46  |     await expect(page.locator('.kpi-value').nth(1)).toContainText('٤٨٠');
  47  |     await expect(page.locator('.dsplash')).toHaveCount(0, { timeout: 4000 });
  48  |     // second view in the same session: no splash
  49  |     await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
  50  |     await expect(page.locator('.oside')).toBeVisible();
  51  |     await expect(page.locator('.dsplash')).toHaveCount(0);
  52  |   });
  53  | 
  54  |   test('reduced motion: no splash, no entrance animation, final numbers immediately', async ({ browser }) => {
  55  |     const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  56  |     const page = await ctx.newPage();
  57  |     await login(page);
  58  |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
  59  |     await expect(page.locator('.kpi-value').nth(1)).toContainText('٤٨٠', { timeout: 1500 });
  60  |     await expect(page.locator('.dsplash')).toHaveCount(0);
  61  |     expect(await page.locator('.kpi').first().evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  62  |     await ctx.close();
  63  |   });
  64  | 
  65  |   test('mobile: no horizontal overflow with the splash and entrance', async ({ browser }) => {
  66  |     const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  67  |     const page = await ctx.newPage();
  68  |     await login(page);
  69  |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
  70  |     await page.waitForTimeout(2800);
  71  |     const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  72  |     expect(w[0]).toBeLessThanOrEqual(w[1]);
  73  |     await ctx.close();
  74  |   });
  75  | 
  76  |   test('sidebar rail: collapses to icons, expands back, persists, tooltip shows, keyboard works, RTL side correct', async ({ page }) => {
  77  |     await login(page);
  78  |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
  79  |     const side = page.locator('.oside');
  80  |     await expect(side).toBeVisible();
  81  |     const w0 = (await side.boundingBox())!.width;
  82  |     expect(w0).toBeGreaterThan(200);
  83  |     // Arabic: the sidebar sits on the right edge
  84  |     const box = (await side.boundingBox())!;
  85  |     expect(box.x + box.width).toBeGreaterThan(1200);
  86  |     const toggle = page.locator('.oside-toggle');
  87  |     await toggle.focus();
  88  |     await page.keyboard.press('Enter');
  89  |     await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '1');
  90  |     await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  91  |     await expect.poll(async () => (await side.boundingBox())!.width, { timeout: 3000 }).toBeLessThan(90);
  92  |     // labels are collapsed, link still has its accessible name, tooltip appears on hover
  93  |     const orders = page.locator('.oside-link[data-tip="الطلبات"]');
  94  |     await expect(orders).toHaveAccessibleName(/الطلبات/);
  95  |     await orders.hover();
  96  |     await expect.poll(async () => orders.evaluate((el) => getComputedStyle(el, '::after').opacity)).toBe('1');
  97  |     // persisted across a reload
  98  |     await page.reload();
  99  |     await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '1');
  100 |     await page.locator('.oside-toggle').click();
  101 |     await expect(page.locator('.oshell')).toHaveAttribute('data-collapsed', '0');
  102 |     await expect.poll(async () => (await page.locator('.oside').boundingBox())!.width, { timeout: 3000 }).toBeGreaterThan(200);
  103 |     // new-order badge on the orders link
  104 |     await expect(page.locator('.oside-link[data-tip="الطلبات"] .oside-badge')).toHaveText('4');
> 105 |     await expect(page.locator('.oside-upgrade')).toHaveAttribute('href', '/pricing');
      |                                                  ^ Error: expect(locator).toHaveAttribute(expected) failed
  106 |   });
  107 | 
  108 |   test('mobile: sidebar stays a drawer (toggle hidden, burger opens it)', async ({ browser }) => {
  109 |     const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  110 |     const page = await ctx.newPage();
  111 |     await login(page);
  112 |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
  113 |     await expect(page.locator('.oside-toggle')).toBeHidden();
  114 |     await page.locator('.oburger').click();
  115 |     await expect(page.locator('.oside.open')).toBeVisible();
  116 |     await expect(page.locator('.oside-lbl').first()).toBeVisible();
  117 |     await ctx.close();
  118 |   });
  119 | 
  120 |   test('assets: screenshots and recording (only with DASH_ASSETS=1)', async ({ browser }) => {
  121 |     test.skip(!ASSETS, 'asset capture only');
  122 |     test.setTimeout(90000);
  123 |     const mk = async (vp: { width: number; height: number }, locale: string, video: boolean) => {
  124 |       const c = await browser.newContext({ viewport: vp, ...(video ? { recordVideo: { dir: '/tmp/dvid', size: vp } } : {}) });
  125 |       await c.addCookies([{ name: 'menusaas_locale', value: locale, url: 'http://localhost:3100' }]);
  126 |       return c;
  127 |     };
  128 |     // desktop AR with recording: login -> splash -> entrance -> navigate to orders and back
  129 |     let c = await mk({ width: 1280, height: 720 }, 'ar', true);
  130 |     let page = await c.newPage();
  131 |     await login(page);
  132 |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`);
  133 |     await page.waitForTimeout(700); await page.screenshot({ path: '/downloads/dash-splash-mid.png' });
  134 |     await page.waitForTimeout(500); await page.screenshot({ path: '/downloads/dash-enter-mid.png' });
  135 |     await page.waitForTimeout(3200); await page.screenshot({ path: '/downloads/dash-desk-ar.png' });
  136 |     await page.hover('.kpi >> nth=1'); await page.waitForTimeout(500);
  137 |     await page.click('.oside-link:has-text("الطلبات")'); await page.waitForTimeout(1800);
  138 |     await page.click('.oside-link:has-text("لوحة التحكم")'); await page.waitForTimeout(2500);
  139 |     await page.click('.oside-toggle'); await page.waitForTimeout(250); await page.screenshot({ path: '/downloads/dash-rail-mid.png' });
  140 |     await page.waitForTimeout(900); await page.screenshot({ path: '/downloads/dash-rail-collapsed.png' });
  141 |     await page.hover('.oside-link >> nth=1'); await page.waitForTimeout(500); await page.screenshot({ path: '/downloads/dash-rail-tooltip.png' });
  142 |     await page.click('.oside-toggle'); await page.waitForTimeout(1500);
  143 |     await c.close();
  144 |     c = await mk({ width: 1440, height: 900 }, 'en', false);
  145 |     page = await c.newPage(); await login(page);
  146 |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`); await page.waitForTimeout(4000);
  147 |     await page.screenshot({ path: '/downloads/dash-desk-en.png' }); await c.close();
  148 |     c = await mk({ width: 390, height: 844 }, 'ar', false);
  149 |     page = await c.newPage(); await login(page);
  150 |     await page.goto(`/dashboard/restaurants/${restaurantId}/overview`); await page.waitForTimeout(4000);
  151 |     await page.screenshot({ path: '/downloads/dash-mob-ar.png', fullPage: true }); await c.close();
  152 |   });
  153 | });
  154 | 
```