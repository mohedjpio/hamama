import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const API = 'http://localhost:3001/api/v1';
const RUN = Date.now();
const upgrade = (id: string) =>
  execFileSync(process.execPath, [path.resolve(__dirname, 'upgrade-plan.mjs'), id, 'pro'], {
    env: { ...process.env, DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas' }, stdio: 'pipe',
  });

// The browser is given a position in Alexandria and the permission to use it,
// so "استخدم موقعي" is exercised for real, not just its failure path.
test.use({
  permissions: ['geolocation'],
  geolocation: { latitude: 31.2001, longitude: 29.9187 },
  locale: 'ar-EG',
  timezoneId: 'Africa/Cairo',
  viewport: { width: 1280, height: 1000 },
});

test.describe.serial('location settings (real browser + API + DB)', () => {
  const ownerEmail = `pw-loc-owner-${RUN}@test.com`;
  let restaurantId = '';
  let token = '';

  test.beforeAll(async ({ request }) => {
    await request.post(`${API}/auth/register`, { data: { email: ownerEmail, password: 'password123', name: 'PW Location' } });
    token = (await (await request.post(`${API}/auth/login`, { data: { email: ownerEmail, password: 'password123' } })).json()).accessToken as string;
    const rest = await (await request.post(`${API}/restaurants`, { headers: { authorization: `Bearer ${token}` }, data: { name: `موقع ${RUN}` } })).json();
    restaurantId = rest.id;
    upgrade(restaurantId);
  });

  test('the offset picker and the map render, and "استخدم موقعي" writes the point and its offset', async ({ page, request }) => {
    await page.goto('/login');
    await page.fill('input[type=email]', ownerEmail);
    await page.fill('input[type=password]', 'password123');
    await page.press('input[type=password]', 'Enter');
    await page.waitForURL(/dashboard/, { timeout: 20000 });

    await page.goto(`/dashboard/restaurants/${restaurantId}`);
    const block = page.locator('[data-testid="location-settings"]');
    await expect(block).toBeVisible({ timeout: 30000 });
    // The picker is the owner's number, and a new restaurant starts at +2.
    await expect(page.locator('#tz-offset')).toHaveValue('120');
    // Half-hour steps exist: +3 is its own option, and +3:30 is another.
    await expect(page.locator('#tz-offset option[value="180"]')).toHaveText('GMT+3');
    await expect(page.locator('#tz-offset option[value="210"]')).toHaveText('GMT+3:30');
    // The map is a real Leaflet map with OSM tiles.
    const map = page.locator('[data-testid="location-map"]');
    await expect(map).toBeVisible();
    await expect(page.locator('[data-testid="location-map"] .leaflet-tile')).not.toHaveCount(0, { timeout: 20000 });
    await expect(page.locator('[data-testid="location-map"] .leaflet-control-attribution')).toContainText('OpenStreetMap');

    await expect(page.locator('[data-testid="offset-source"]')).toContainText('لسه متحددش');

    // The button, with a real position behind it.
    await page.getByRole('button', { name: 'استخدم موقعي' }).click();
    await expect(page.locator('[data-testid="offset-source"]')).toContainText('من الموقع', { timeout: 20000 });
    // The screenshot is taken here: the point came from the browser, so the
    // source line reads "from the location" and the pin sits on the map.
    await expect(page.locator('[data-testid="location-map"] .leaflet-tile')).not.toHaveCount(0);
    await page.locator('[data-testid="location-settings"]').screenshot({ path: '/downloads/settings-location-prod.png' });

    // What the browser did, read back from the API.
    const saved = await (await request.get(`${API}/restaurants/${restaurantId}`, { headers: { authorization: `Bearer ${token}` } })).json();
    expect(Number(saved.latitude)).toBeCloseTo(31.2001, 3);
    expect(Number(saved.longitude)).toBeCloseTo(29.9187, 3);
    expect(saved.timezoneOffsetMinutes).toBe(120);
    expect(saved.timezoneSource).toBe('pin');

    // Picking an offset by hand moves the source to manual and saves it.
    await page.selectOption('#tz-offset', '180');
    await expect(page.locator('[data-testid="offset-source"]')).toContainText('يدوي');
    const after = await (await request.get(`${API}/restaurants/${restaurantId}`, { headers: { authorization: `Bearer ${token}` } })).json();
    expect(after.timezoneOffsetMinutes).toBe(180);
    expect(after.timezoneSource).toBe('manual');

    await page.screenshot({ path: '/downloads/settings-location-prod-full.png', fullPage: true });
  });
});
