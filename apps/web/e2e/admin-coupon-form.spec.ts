import { test, expect, type Page } from '@playwright/test';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

// Real browser + real API + real DB. Own plan code per run: never edits the shared starter/pro rows.
// SHOTS=<dir> also writes desktop + mobile screenshots; VIDEO=1 records the desktop flow.
const API = 'http://localhost:3001/api/v1';
const OUT = process.env.SHOTS ?? '';
const PERMS = ['restaurants.read', 'restaurants.suspend', 'users.read', 'audit.read', 'coupons.manage', 'admins.manage', 'plans.manage'];

async function grant(email: string, perms: string[], role: string) {
  const db = new Client({ host: 'localhost', port: 5433, user: 'postgres', password: 'postgres', database: 'menusaas' });
  await db.connect();
  try {
    const u = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
    const r = await db.query('INSERT INTO "PlatformRole" (id, name) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id', [randomUUID(), role]);
    for (const action of perms) {
      await db.query('INSERT INTO "PlatformPermission" (id, "roleId", action) VALUES ($1, $2, $3) ON CONFLICT ("roleId", action) DO NOTHING', [randomUUID(), r.rows[0].id, action]);
    }
    await db.query('INSERT INTO "PlatformAdmin" ("userId", "roleId") VALUES ($1, $2) ON CONFLICT ("userId") DO UPDATE SET "roleId" = EXCLUDED."roleId", "totpEnabled" = false, "totpSecret" = NULL', [u.rows[0].id, r.rows[0].id]);
  } finally { await db.end(); }
}

test.describe('admin console coupon form (browser)', () => {
  test.setTimeout(90000);
  const RUN = Date.now();
  const email = `pw-cform-admin-${RUN}@test.com`;
  const code = `CF${String(RUN).slice(-7)}`;

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Coupon Form' } });
    await grant(email, PERMS, 'superadmin');
  });

  for (const vp of [{ n: 'desktop', w: 1440, h: 900 }, { n: 'mobile', w: 390, h: 844 }]) {
    test(`100 and bad values are refused with a clear message, a valid one is created (${vp.n})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
      const page = await ctx.newPage();
      const posts: string[] = [];
      page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/admin/coupons')) posts.push(r.url()); });
      await page.goto('/login');
      await page.fill('input[type=email]', email);
      await page.fill('input[type=password]', 'password123');
      await page.click('.af-submit');
      await page.waitForURL('**/dashboard');
      await page.goto('/admin');
      const sec = page.locator('#coupons');
      await expect(sec).toBeVisible();
      const codeIn = sec.locator('input').nth(0);
      const pctIn = sec.locator('input').nth(1);
      await expect(pctIn).toHaveAttribute('max', '99');

      const run = `${code}${vp.n[0]}`;
      for (const bad of ['100', '150', '0', '-5', '10.5']) {
        await codeIn.fill(run); await pctIn.fill(bad);
        await sec.locator('button').first().click();
        const alert = sec.locator('[role=alert]');
        await expect(alert).toBeVisible();
        await expect(alert).toContainText(/99/);
      }
      expect(posts).toHaveLength(0); // refused in the browser, nothing was sent

      await pctIn.fill('99'); await codeIn.fill(run);
      await sec.locator('button').first().click();
      await expect(sec.locator('[role=alert]')).toHaveCount(0);
      await expect(sec).toContainText(run);
      await expect(sec).toContainText('99%');
      expect(posts).toHaveLength(1);

      // the same code again: the API says it exists and the form shows that message
      await codeIn.fill(run.toLowerCase()); await pctIn.fill('5');
      await sec.locator('button').first().click();
      await expect(sec.locator('[role=alert]')).toBeVisible();
      if (OUT) { mkdirSync(OUT, { recursive: true }); await sec.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}/admin-coupon-form-${vp.n}.png` }); }
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log('horizontal overflow px', vp.n, over);
      expect(over).toBeLessThanOrEqual(1);
      await ctx.close();
    });
  }
});
