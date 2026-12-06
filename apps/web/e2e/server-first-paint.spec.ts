import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const API_LOG = '/tmp/pw-api.log';
const RUN = Date.now();

/** Test-only DB write: switch the restaurant's subscription to a plan. */
function upgrade(restaurantId: string, plan: string) {
  execFileSync(process.execPath, [path.resolve(__dirname, 'upgrade-plan.mjs'), restaurantId, plan], {
    env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' },
    stdio: 'pipe',
  });
}

/** Dev log transport writes invite emails (with tokens) to the API log. */
function inviteTokenFor(email: string): string {
  const lines = readFileSync(API_LOG, 'utf8').split('\n')
    .filter((l) => l.includes(`to=${email}`) && l.includes('accept-invite?token='));
  expect(lines.length).toBeGreaterThan(0);
  const m = lines[lines.length - 1].match(/accept-invite\?token=([a-f0-9]+)/);
  expect(m).not.toBeNull();
  return m![1];
}

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', 'password123');
  await page.click('button:has-text("دخول")');
  await page.waitForURL(/dashboard/, { timeout: 15000 });
}

/**
 * The dashboard is rendered on the server now, so the role gate has to hold in
 * two places: the HTML a direct request returns, and every client-side
 * navigation afterwards (a shared server layout is not re-rendered by the
 * browser's router, so the gate cannot live only there).
 */
test.describe.serial('server first paint and the role gate', () => {
  const ownerEmail = `sfp-owner-${RUN}@test.com`;
  const cashierEmail = `sfp-cashier-${RUN}@test.com`;
  const kitchenEmail = `sfp-kitchen-${RUN}@test.com`;
  let ownerToken = '';
  let restaurantId = '';
  let secondRestaurantId = '';
  let productId = '';
  let cashierToken = '';
  let kitchenToken = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email: ownerEmail, password: 'password123', name: 'SFP Owner' } });
    const ownerLogin = await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json();
    ownerToken = ownerLogin.accessToken;
    const headers = { authorization: `Bearer ${ownerToken}` };

    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم البداية ${RUN}` } })).json();
    restaurantId = rest.id;
    const menu = await (await request.post(`${API}/restaurants/${restaurantId}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    const prod = await (await request.post(`/restaurants/${restaurantId}/categories/${cat.id}/products`.replace(/^\//, `${API}/`), { headers, data: { name: 'فراخ', basePrice: 90 } })).json();
    productId = prod.id;
    expect((await request.post(`${API}/restaurants/${restaurantId}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);

    // a second restaurant owned by the same owner: the switcher must re-evaluate
    const rest2 = await (await request.post(`${API}/restaurants`, { headers, data: { name: `مطعم التبديل ${RUN}` } })).json();
    secondRestaurantId = rest2.id;

    // two orders so the overview has real numbers in its first paint
    for (const phone of ['01000001111', '01000002222']) {
      const placed = await request.post(`${API}/public/menus/${rest.slug}/orders`, {
        data: { type: 'PICKUP', customerName: 'زبون البداية', customerPhone: phone, items: [{ productId, quantity: 1 }] },
      });
      expect(placed.ok()).toBe(true);
    }

    // staff accounts need a plan that has them
    upgrade(restaurantId, 'pro');
    upgrade(secondRestaurantId, 'pro');
    for (const [email, role] of [[cashierEmail, 'CASHIER'], [kitchenEmail, 'KITCHEN']] as const) {
      const invited = await request.post(`${API}/restaurants/${restaurantId}/staff/invites`, { headers, data: { email, role } });
      expect(invited.ok()).toBe(true);
      const accepted = await request.post(`${API}/invites/accept`, {
        data: { token: inviteTokenFor(email), name: `SFP ${role}`, password: 'password123' },
      });
      expect(accepted.ok()).toBe(true);
    }
    // The same person, a different role at the other restaurant: the switcher
    // has to re-evaluate the membership for the restaurant it lands on.
    cashierToken = (await (await request.post(`${API}/auth/login`, { data: { email: cashierEmail, password: 'password123' } })).json()).accessToken;
    const invitedAtB = await request.post(`${API}/restaurants/${secondRestaurantId}/staff/invites`, {
      headers, data: { email: cashierEmail, role: 'KITCHEN' },
    });
    expect(invitedAtB.ok()).toBe(true);
    const claimed = await request.post(`${API}/invites/claim`, {
      headers: { authorization: `Bearer ${cashierToken}` },
      data: { token: inviteTokenFor(cashierEmail) },
    });
    expect(claimed.ok()).toBe(true);
    kitchenToken = (await (await request.post(`${API}/auth/login`, { data: { email: kitchenEmail, password: 'password123' } })).json()).accessToken;
  });

  /** The HTML a direct request with that account's own token returns. */
  async function htmlFor(request: import('@playwright/test').APIRequestContext, token: string, url: string) {
    const res = await request.get(url, { headers: { cookie: `accessToken=${token}` } });
    expect(res.ok()).toBe(true);
    return res.text();
  }

  test('the owner overview HTML carries the shell and the real numbers', async ({ request }) => {
    const html = await htmlFor(request, ownerToken, `/dashboard/restaurants/${restaurantId}/overview`);
    expect(html).toContain('oside-link');          // the sidebar, server-rendered
    expect(html).toContain('kpi-value');           // the KPI cards
    expect(html).toContain('٢');                   // two orders, in Arabic digits
    expect(html).not.toContain('data-testid="not-allowed"');
  });

  test('direct request: a cashier and a kitchen account get the panel and none of the page', async ({ request }) => {
    const cashierOverview = await htmlFor(request, cashierToken, `/dashboard/restaurants/${restaurantId}/overview`);
    expect(cashierOverview).toContain('data-testid="not-allowed"');
    expect(cashierOverview).not.toContain('kpi-value');

    const kitchenTeam = await htmlFor(request, kitchenToken, `/dashboard/restaurants/${restaurantId}/team`);
    expect(kitchenTeam).toContain('data-testid="not-allowed"');
    expect(kitchenTeam).not.toContain('team-roleopt');
  });

  test('client-side navigation re-evaluates the role instead of keeping the first one', async ({ page }) => {
    // The server layout is not re-rendered by the browser's router, so the gate
    // has to be re-evaluated on the client. Switching restaurant and coming back
    // is a client-side navigation in both directions, with a different role on
    // each side: cashier at the first restaurant, kitchen at the second.
    await login(page, cashierEmail);
    // two memberships now, so the login lands on the restaurant list: open the till directly
    await page.goto(`/dashboard/restaurants/${restaurantId}/orders`);
    await expect(page.locator('.oside-link.active')).toHaveAttribute('href', new RegExp('/orders$'));

    await page.locator('.orest-chip').click();
    await page.locator('.omenu-item', { hasText: 'مطعم التبديل' }).click();
    await page.waitForURL(new RegExp(`/dashboard/restaurants/${secondRestaurantId}/kitchen`));
    await expect(page.locator('.oside-nav')).toContainText('المطبخ');
    await expect(page.locator('.oside-nav')).not.toContainText('الطلبات');
    await expect(page.locator('.oside-link.active')).toHaveAttribute('href', new RegExp('/kitchen$'));

    // back through the browser's own history: client-side again, and the role
    // and the nav must come back to the cashier's, not stay on the kitchen's
    await page.goBack();
    await page.waitForURL(new RegExp(`/dashboard/restaurants/${restaurantId}/orders`));
    await expect(page.locator('.oside-nav')).toContainText('الطلبات');
    await expect(page.locator('.oside-nav')).not.toContainText('المطبخ');
    await expect(page.locator('.oside-link.active')).toHaveAttribute('href', new RegExp('/orders$'));
  });

  test('the gate is per restaurant: the same token is a kitchen there and a stranger elsewhere', async ({ request }) => {
    // kitchen at the second restaurant: its own section is fine, the owner's is not
    const kitchenHome = await htmlFor(request, cashierToken, `/dashboard/restaurants/${secondRestaurantId}/kitchen`);
    expect(kitchenHome).not.toContain('data-testid="not-allowed"');
    const ownerSection = await htmlFor(request, cashierToken, `/dashboard/restaurants/${secondRestaurantId}/overview`);
    expect(ownerSection).toContain('data-testid="not-allowed"');
    expect(ownerSection).not.toContain('kpi-value');
    // and the first restaurant still answers with the cashier's role, not the kitchen one
    const cashierTill = await htmlFor(request, cashierToken, `/dashboard/restaurants/${restaurantId}/orders`);
    expect(cashierTill).not.toContain('data-testid="not-allowed"');
    const kitchenAtA = await htmlFor(request, cashierToken, `/dashboard/restaurants/${restaurantId}/kitchen`);
    expect(kitchenAtA).toContain('data-testid="not-allowed"');
  });
});
