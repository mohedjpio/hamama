import { test, expect } from '@playwright/test';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';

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

/** Batch: owner order analytics + superadmin platform dashboard. */
test.describe('dashboards (real browser + real API + real DB)', () => {
  const email = `pw-dash-${Date.now()}@test.com`;
  let slug = '';
  let restaurantId = '';
  let productId = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW Dash' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم الداشبورد ${Date.now()}` } })).json();
    slug = rest.slug; restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`${API}/restaurants/${restaurantId}/categories/${cat.id}/products`, { headers, data: { name: 'مولوخية', basePrice: 70 } })).json();
    productId = prod.id;
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);
    // two real orders so the analytics sections have data
    for (const [name, phone, qty] of [['زبون أول', '01012340001', 2], ['زبون تاني', '01012340002', 1]] as const) {
      const res = await request.post(`${API}/public/menus/${slug}/orders`, {
        data: { type: 'PICKUP', customerName: name, customerPhone: phone, items: [{ productId, quantity: qty }] },
      });
      expect(res.ok()).toBe(true);
    }
  });

  async function login(page: import('@playwright/test').Page, asEmail = email) {
    await page.goto('/login');
    await page.fill('input[type=email]', asEmail);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard|admin/, { timeout: 15000 });
  }

  test('owner analytics page shows order stats: cards, chart, statuses, peak hours, top products', async ({ page }) => {
    await login(page);
    await page.goto(`/dashboard/restaurants/${restaurantId}/analytics`);
    await expect(page.getByText('الإيراد').first()).toBeVisible();
    await expect(page.getByText('متوسط الطلب')).toBeVisible();
    await expect(page.getByText('الطلبات والإيراد يوميًا')).toBeVisible();
    await expect(page.getByText('حالات الطلبات')).toBeVisible();
    // The heading names the restaurant's own clock (GMT+2 for the seeded
    // restaurant, which is on the +120 offset), not a fixed UTC label.
    await expect(page.getByText('أوقات الذروة (GMT+2)')).toBeVisible();
    await expect(page.getByText('الأكثر طلبًا')).toBeVisible();
    // 2 orders x base 70: quantities 2+1 -> revenue 210, top product مولوخية
    await expect(page.getByText('٢١٠٫٠٠ ج.م.').or(page.getByText('٢١٠ ج.م.')).first()).toBeVisible();
    await expect(page.getByText('مولوخية').first()).toBeVisible();
    // status chip: 2 NEW
    await expect(page.getByText('جديد · ٢')).toBeVisible();
  });

  test('superadmin platform dashboard shows platform-wide stats', async ({ page }) => {
    await grantAdmin(email);
    await login(page);
    await page.goto('/admin');
    await expect(page.getByText('أكثر المطاعم طلبًا')).toBeVisible({ timeout: 15000 });
    await expect(page.getByText('الطلبات والإيراد يوميًا')).toBeVisible();
    await expect(page.getByText('مطعم الداشبورد', { exact: false }).first()).toBeVisible();
  });

  test('platform-stats API rejects non-admin', async ({ request }) => {
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    // email is a platform admin from the previous test; use a fresh non-admin
    const plain = `pw-plain-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email: plain, password: 'password123', name: 'Plain' } });
    const pl = await (await request.post(`${API}/auth/login`, { data: { email: plain, password: 'password123' } })).json();
    const res = await request.get(`${API}/admin/platform-stats`, { headers: { authorization: `Bearer ${pl.accessToken}` } });
    expect(res.status()).toBe(403);
    void login;
  });
});
