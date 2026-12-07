import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { pgConfig } from './db-env';
import { randomUUID } from 'node:crypto';

const API = 'http://localhost:3001/api/v1';
const BASE_PERMS = ['restaurants.read', 'restaurants.suspend', 'users.read', 'audit.read', 'coupons.manage', 'admins.manage', 'plans.manage'];

/**
 * The restaurant log tab is gated by restaurants.log.view, which no role holds
 * by default - not even the superadmin role. The tab's visibility comes from
 * /admin/me, the same PlatformPermission rows the API guard reads, so a tab
 * cannot show up for an admin the endpoint would refuse.
 */
test.describe('admin console: restaurant log tab', () => {
  const email = `pw-log-${Date.now()}@test.com`;
  let restaurantId = '';
  let roleId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Log' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم اللوج ${Date.now()}` } })).json();
    restaurantId = rest.id;

    // platform admin with the full default permission set, minus the log
    const db = new Client(pgConfig());
    await db.connect();
    try {
      const u = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
      const role = await db.query(
        'INSERT INTO "PlatformRole" (id, name) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id',
        [randomUUID(), 'superadmin']);
      roleId = role.rows[0].id;
      // the role is shared by name across runs: start from a clean permission set
      await db.query('DELETE FROM "PlatformPermission" WHERE "roleId" = $1', [roleId]);
      for (const action of BASE_PERMS) {
        await db.query(
          'INSERT INTO "PlatformPermission" (id, "roleId", action) VALUES ($1, $2, $3) ON CONFLICT ("roleId", action) DO NOTHING',
          [randomUUID(), roleId, action]);
      }
      await db.query(
        'INSERT INTO "PlatformAdmin" ("userId", "roleId") VALUES ($1, $2) ON CONFLICT ("userId") DO UPDATE SET "roleId" = EXCLUDED."roleId"',
        [u.rows[0].id, roleId]);
    } finally { await db.end(); }
  });

  async function signIn(page: import('@playwright/test').Page) {
    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard|admin/, { timeout: 20000 });
  }

  test('without the permission: no tab, and the API refuses', async ({ page, request }) => {
    await signIn(page);
    await page.goto('/admin');
    await expect(page.getByText('سجل الإجراءات').first()).toBeVisible({ timeout: 20000 });

    // no sidebar entry and no section
    await expect(page.locator('a[href="#restaurant-log"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="restaurant-log"]')).toHaveCount(0);

    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const res = await request.get(`${API}/admin/restaurant-log`, { headers: { authorization: `Bearer ${login.accessToken}` } });
    expect(res.status()).toBe(403);
  });

  test('after granting it: tab appears, suspend shows before/after, a read is recorded', async ({ page, request }) => {
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };

    // grant it to the role from the roles screen's endpoint
    const patch = await request.patch(`${API}/admin/roles/${roleId}/permissions`, {
      headers, data: { permissions: [...BASE_PERMS, 'restaurants.log.view'] },
    });
    expect(patch.ok()).toBe(true);

    // an admin action lands in the timeline
    const suspend = await request.post(`${API}/admin/restaurants/${restaurantId}/suspend`, { headers, data: { reason: 'pw' } });
    expect(suspend.ok()).toBe(true);

    await signIn(page);
    await page.goto('/admin');
    await expect(page.locator('a[href="#restaurant-log"]')).toHaveCount(1, { timeout: 20000 });
    const section = page.locator('[data-testid="restaurant-log"]');
    await expect(section).toBeVisible();

    // filter to the restaurant: this read is itself recorded
    await section.locator('select').selectOption(restaurantId);
    const entry = section.locator('li', { hasText: 'restaurants.suspend' }).first();
    await expect(entry).toBeVisible({ timeout: 15000 });
    await expect(entry).toContainText('قبل');
    await expect(entry).toContainText('بعد');
    await expect(entry).toContainText(email);

    // the read row shows up in the same timeline
    await expect(section.locator('li', { hasText: 'restaurants.log.view' }).first()).toBeVisible({ timeout: 15000 });
  });
});
