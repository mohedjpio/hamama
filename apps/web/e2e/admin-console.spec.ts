import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { totpCode } from '../../api/src/common/totp.util';

const API = 'http://localhost:3001/api/v1';
const PERMS = ['restaurants.read', 'restaurants.suspend', 'users.read', 'audit.read', 'coupons.manage', 'admins.manage', 'plans.manage'];

/** Grant platform admin directly in the DB (no API bootstrap for security). */
async function grantAdmin(email: string) {
  const db = new Client({ host: 'localhost', port: 5433, user: 'postgres', password: 'postgres', database: 'menusaas' });
  await db.connect();
  try {
    const u = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
    if (!u.rows[0]) throw new Error('user not found: ' + email);
    const userId = u.rows[0].id;
    const r = await db.query(
      'INSERT INTO "PlatformRole" (id, name) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id',
      [randomUUID(), 'superadmin']);
    const roleId = r.rows[0].id;
    for (const action of PERMS) {
      await db.query(
        'INSERT INTO "PlatformPermission" (id, "roleId", action) VALUES ($1, $2, $3) ON CONFLICT ("roleId", action) DO NOTHING',
        [randomUUID(), roleId, action]);
    }
    await db.query(
      'INSERT INTO "PlatformAdmin" ("userId", "roleId") VALUES ($1, $2) ON CONFLICT ("userId") DO UPDATE SET "roleId" = EXCLUDED."roleId", "totpEnabled" = false, "totpSecret" = NULL',
      [userId, roleId]);
  } finally { await db.end(); }
}

test.describe('admin console (real browser + real API + real DB)', () => {
  const email = `pw-admin-console-${Date.now()}@test.com`;
  let slug = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Admin' } });
    await grantAdmin(email);
    // a restaurant to suspend, with a published menu
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الأدمن ${Date.now()}` } })).json();
    slug = rest.slug;
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: 'طبق', basePrice: 50 } });
    const pub = await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
    expect(pub.ok()).toBe(true);
  });

  async function login(page: import('@playwright/test').Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL('**/dashboard');
  }

  test('console sections render: analytics chart, admins table, plans controls', async ({ page }) => {
    await login(page);
    await page.goto('/admin');
    await expect(page.locator('h1')).toContainText('لوحة تحكم المنصة');
    await expect(page.locator('h2', { hasText: 'التحليلات' })).toBeVisible();
    await expect(page.locator('h2', { hasText: 'مديرو المنصة' })).toBeVisible();
    await expect(page.locator('section:has(h2:text("مديرو المنصة")) tr', { hasText: email }).first()).toBeVisible();
    await expect(page.locator('select[aria-label="تغيير الخطة"]').first()).toBeVisible();
    // analytics bars present (14 buckets)
    await expect(page.locator('section:has(h2:text("التحليلات")) [role="img"]').first().locator('> div')).toHaveCount(14);
  });

  test('suspend from the UI takes the public menu offline; unsuspend restores it', async ({ page }) => {
    await login(page);
    // customer sees the menu
    await page.goto(`/m/${slug}`);
    await expect(page.locator('text=طبق')).toBeVisible();

    await page.goto('/admin');
    const row = page.locator('tr', { hasText: slug });
    await row.locator('button', { hasText: 'إيقاف' }).click();
    await expect(row.locator('button', { hasText: 'رفع الإيقاف' })).toBeVisible();

    // customer now sees not-found
    await page.goto(`/m/${slug}`);
    await expect(page.locator('text=طبق')).toHaveCount(0);

    await page.goto('/admin');
    const row2 = page.locator('tr', { hasText: slug });
    await row2.locator('button', { hasText: 'رفع الإيقاف' }).click();
    await expect(row2.locator('button', { hasText: 'إيقاف' })).toBeVisible();

    await page.goto(`/m/${slug}`);
    await expect(page.locator('text=طبق')).toBeVisible();
  });

  test('extend trial from the UI records an audit entry', async ({ page }) => {
    await login(page);
    await page.goto('/admin');
    page.once('dialog', (d) => void d.accept('7'));
    await page.locator('tr', { hasText: slug }).locator('button', { hasText: 'تمديد التجربة' }).click();
    await page.waitForTimeout(1500);
    await expect(page.locator('section:has(h2:text("سجل الإجراءات"))')).toContainText('subscriptions.extend_trial');
  });

  test('2FA: enable in the console, login then demands the authenticator code', async ({ page }) => {
    await login(page);
    await page.goto('/admin');
    await page.locator('button', { hasText: 'تفعيل التحقق بخطوتين' }).click();
    const secret = (await page.locator('code').innerText()).trim();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    await page.locator('input[aria-label="2FA code"]').fill(totpCode(secret));
    await page.locator('button', { hasText: 'تأكيد وتفعيل' }).click();
    await expect(page.locator('button', { hasText: 'تفعيل التحقق بخطوتين' })).toHaveCount(0, { timeout: 8000 });

    // new login must pass the 2FA step
    await page.evaluate(() => { localStorage.clear(); });
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await expect(page.locator('input[aria-label="2FA code"]')).toBeVisible();
    await page.locator('input[aria-label="2FA code"]').fill(totpCode(secret));
    await page.click('button:has-text("تأكيد الدخول")');
    await page.waitForURL('**/dashboard');
  });
});
