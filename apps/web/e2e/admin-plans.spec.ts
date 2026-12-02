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

test.describe('admin plan management (browser)', () => {
  test.setTimeout(110000);
  const RUN = Date.now();
  const email = `pw-plans-admin-${RUN}@test.com`;
  const limited = `pw-plans-ltd-${RUN}@test.com`;
  const code = `gold${String(RUN).slice(-6)}`;
  let restId = '';
  let token = '';

  async function login(page: Page, e: string) {
    await page.goto('/login');
    await page.fill('input[type=email]', e);
    await page.fill('input[type=password]', 'password123');
    await page.click('.af-submit');
    await page.waitForURL('**/dashboard');
  }
  async function shot(page: Page, name: string, vp: string) {
    if (!OUT) return;
    mkdirSync(OUT, { recursive: true });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/${name}-${vp}.png` });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    console.log(`${name}-${vp} horizontal overflow px: ${sw}`);
  }
  const card = (page: Page) => page.locator(`#plans li[data-plan="${code}"]`);

  test.beforeAll(async ({ request }) => {
    for (const e of [email, limited]) await request.post(`${API}/auth/register`, { data: { email: e, password: 'password123', name: 'PW Plans' } });
    await grant(email, PERMS, 'superadmin');
    await grant(limited, ['restaurants.read'], 'pw-support');
    const l = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    token = l.accessToken;
    const rest = await (await request.post(`${API}/restaurants`, { headers: { authorization: `Bearer ${token}` }, data: { name: `مطعم الخطط ${RUN}` } })).json();
    restId = rest.id;
  });

  test('create, validate, edit, deactivate from the UI; subscribers keep the plan; read-only admin sees no plan section', async ({ browser, request }) => {
    const vids = !!process.env.VIDEO && !!OUT;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(vids ? { recordVideo: { dir: `${OUT}/video`, size: { width: 1440, height: 900 } } } : {}) });
    const page = await ctx.newPage();
    await login(page, email);
    await page.goto('/admin');
    await expect(page.locator('#plans')).toBeVisible();
    await expect(page.locator('#plans li[data-plan="starter"]')).toBeVisible();
    await expect(page.locator('#plans li[data-plan="pro"]')).toBeVisible();
    await expect(page.locator('#plans li[data-plan="starter"]')).toContainText('خطة أساسية للتجربة');
    await page.locator('#plans').scrollIntoViewIfNeeded();
    await shot(page, 'plans-list', 'desktop');

    // create
    await page.getByRole('button', { name: 'خطة جديدة' }).click();
    const form = page.locator('#plans form');
    await form.getByLabel('الكود').fill('Bad Code');
    await form.getByLabel('الاسم').fill(`Gold ${code}`);
    await form.getByLabel('السعر الشهري').fill('350');
    await form.getByLabel('السعر السنوي').fill('3500');
    await form.getByLabel('حد المنتجات').fill('120');
    await form.getByLabel('حسابات الفريق', { exact: true }).check();
    await form.getByRole('button', { name: 'حفظ' }).click();
    await expect(card(page)).toHaveCount(0); // blocked by the code pattern, nothing created
    await form.getByLabel('الكود').fill(code);
    await shot(page, 'plans-create-form', 'desktop');
    await form.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByText('الخطة اتعملت.')).toBeVisible();
    await expect(card(page)).toContainText(`Gold ${code}`);
    await expect(card(page)).toContainText('120');
    await expect(card(page)).toContainText('بلا حد'); // menus left blank = unlimited

    // duplicate code -> server error shown
    await page.getByRole('button', { name: 'خطة جديدة' }).click();
    const f2 = page.locator('#plans form');
    await f2.getByLabel('الكود').fill(code);
    await f2.getByLabel('الاسم').fill('Dup');
    await f2.getByLabel('السعر الشهري').fill('1');
    await f2.getByLabel('السعر السنوي').fill('10');
    await f2.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByText('الكود ده مستخدم في خطة تانية.')).toBeVisible();
    await page.getByRole('button', { name: 'إلغاء' }).first().click();

    // edit the price
    await card(page).getByRole('button', { name: 'تعديل' }).click();
    const f3 = card(page).locator('form');
    await expect(f3.getByLabel('الكود')).toHaveCount(0); // code is not editable
    await f3.getByLabel('السعر الشهري').fill('399');
    await shot(page, 'plans-edit-form', 'desktop');
    await f3.getByRole('button', { name: 'حفظ' }).click();
    await expect(page.getByText('التعديلات اتحفظت.')).toBeVisible();
    await expect(card(page)).toContainText('٣٩٩');

    // put the restaurant on it (admin API), then stop selling it from the UI
    const plans = await (await request.get(`${API}/admin/plans/all`, { headers: { authorization: `Bearer ${token}` } })).json();
    const gold = plans.find((p: { code: string }) => p.code === code);
    const cp = await request.post(`${API}/admin/restaurants/${restId}/change-plan`, { headers: { authorization: `Bearer ${token}` }, data: { planId: gold.id } });
    expect(cp.ok()).toBe(true);
    await page.reload();
    await expect(card(page)).toContainText('مشتركين: 1');
    await card(page).getByRole('button', { name: 'إيقاف البيع' }).click();
    await expect(card(page).getByRole('button', { name: 'أكيد؟ اضغط تاني' })).toBeVisible();
    await card(page).getByRole('button', { name: 'أكيد؟ اضغط تاني' }).click();
    await expect(page.getByText('الخطة وقفت للبيع.')).toBeVisible();
    await expect(card(page)).toContainText('موقوفة');
    await shot(page, 'plans-deactivated', 'desktop');

    // the owner's upgrade page no longer offers it, but the subscriber still has it
    await page.goto(`/dashboard/restaurants/${restId}/billing`);
    await expect(page.locator('.bill-status').first()).toBeVisible();
    await expect(page.locator('.bill-current')).toContainText(`Gold ${code}`);
    await expect(page.locator('.bill-plans')).not.toContainText(`Gold ${code}`); // not offered any more

    // back on sale
    await page.goto('/admin');
    await card(page).getByRole('button', { name: 'إعادة التفعيل' }).click();
    await expect(page.getByText('الخطة رجعت للبيع.')).toBeVisible();
    await page.waitForTimeout(800);
    await ctx.close();
    // leave the shared catalog clean for other specs
    await request.post(`${API}/admin/plans/${gold.id}/deactivate`, { headers: { authorization: `Bearer ${token}` } });

    // audit trail via API
    const audit = await (await request.get(`${API}/admin/audit-log?take=30`, { headers: { authorization: `Bearer ${token}` } })).json();
    const acts = audit.filter((a: { targetId: string }) => a.targetId === gold.id).map((a: { action: string }) => a.action).sort();
    expect(acts).toEqual(['plans.activate', 'plans.create', 'plans.deactivate', 'plans.deactivate', 'plans.update']);

    // an admin without plans.manage: dashboard loads, plan section is not rendered
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p2 = await ctx2.newPage();
    await login(p2, limited);
    await p2.goto('/admin');
    await p2.waitForTimeout(2500);
    await expect(p2.locator('#plans')).toHaveCount(0);
    await ctx2.close();
  });

  test('mobile layout', async ({ browser }) => {
    test.skip(!OUT, 'SHOTS only');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await login(page, email);
    await page.goto('/admin');
    await page.locator('#plans').scrollIntoViewIfNeeded();
    await expect(page.locator('#plans li[data-plan="pro"]')).toBeVisible();
    await shot(page, 'plans-list', 'mobile');
    await page.locator('#plans li[data-plan="pro"]').getByRole('button', { name: 'تعديل' }).click();
    await page.locator('#plans li[data-plan="pro"]').locator('form').scrollIntoViewIfNeeded();
    await shot(page, 'plans-edit-form', 'mobile');
    await page.getByRole('button', { name: 'خطة جديدة' }).scrollIntoViewIfNeeded();
    await ctx.close();
  });
});
