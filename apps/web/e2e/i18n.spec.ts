import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

test.describe('i18n (real browser + real API)', () => {
  test('nav switcher changes language, direction, and persists across pages and reload', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');

    await page.getByRole('button', { name: 'EN' }).click();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('h1')).toContainText('Every Hamama restaurant in one place');

    await page.goto('/pricing');
    await expect(page.locator('h1')).toHaveText('Pricing');
    const cookie = (await context.cookies()).find((c) => c.name === 'menusaas_locale');
    expect(cookie?.value).toBe('en');

    await page.getByRole('button', { name: 'FR' }).click();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('h1')).toHaveText('Tarifs');
    await page.reload();
    await expect(page.locator('h1')).toHaveText('Tarifs');

    await page.getByRole('button', { name: 'عربي' }).click();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('h1')).toHaveText('الأسعار');
  });

  test('auth page shows translated error for bad credentials in French', async ({ page, context }) => {
    await context.addCookies([{ name: 'menusaas_locale', value: 'fr', url: 'http://localhost:3100' }]);
    await page.goto('/login');
    await expect(page.locator('h1')).toHaveText('Connexion');
    await page.getByPlaceholder('E-mail').fill('nobody@test.com');
    await page.getByPlaceholder('Mot de passe').fill('wrongpassword1');
    await page.locator('.af-submit').click();
    await expect(page.locator('p[role=alert]')).toContainText('incorrect');
  });

  test('public menu toggle switches language/direction with fallback; ?lang is URL-aware', async ({ page, request }) => {
    const email = `i18n-pw-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'T' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const h = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers: h, data: { name: `اختبار ${Date.now()}` } })).json();
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers: h, data: { name: 'م' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers: h, data: { name: 'مشروبات', nameEn: 'Drinks', nameFr: 'Boissons' } })).json();
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: h, data: { name: 'قهوة', nameEn: 'Coffee', nameFr: 'Café', basePrice: 30 } });
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers: h, data: { name: 'شاي', nameEn: 'Tea', basePrice: 20 } });
    await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers: h });

    await page.goto(`/m/${rest.slug}`);
    await expect(page.getByRole('heading', { name: 'مشروبات' })).toBeVisible();
    await expect(page.locator('main[dir]').first()).toHaveAttribute('dir', 'rtl');

    await page.getByRole('button', { name: 'Français' }).last().click();
    await expect(page).toHaveURL(/lang=fr/);
    await expect(page.getByRole('heading', { name: 'Boissons' })).toBeVisible();
    await expect(page.getByText('Café', { exact: true })).toBeVisible();
    await expect(page.getByText('Tea', { exact: true })).toBeVisible(); // fr missing -> en fallback
    await expect(page.locator('main[dir]').first()).toHaveAttribute('dir', 'ltr');
    await expect(page.getByText(/30[\s\u00a0]EGP/)).toBeVisible();

    await page.goto(`/m/${rest.slug}?lang=en`);
    await expect(page.getByRole('heading', { name: 'Drinks' })).toBeVisible();
  });

  test('the public directory speaks all three languages: title, direction and empty state', async ({ browser }) => {
    const cases = [
      { locale: 'ar', dir: 'rtl', title: 'كل مطاعم حمامة في مكان واحد', empty: 'مفيش حاجة بالاسم ده' },
      { locale: 'en', dir: 'ltr', title: 'Every Hamama restaurant in one place', empty: 'Nothing matches that' },
      { locale: 'fr', dir: 'ltr', title: 'Tous les restaurants Hamama au même endroit', empty: 'Aucun résultat' },
    ];
    for (const c of cases) {
      const ctx = await browser.newContext();
      await ctx.addCookies([{ name: 'menusaas_locale', value: c.locale, url: 'http://localhost:3100' }]);
      const page = await ctx.newPage();
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('dir', c.dir);
      await expect(page.locator('html')).toHaveAttribute('lang', c.locale);
      await expect(page.locator('h1')).toHaveText(c.title);
      // A query nothing can match must land on the localized empty state, not
      // on an Arabic leftover.
      await page.goto('/?q=zzzz-no-such-dish');
      await expect(page.locator('.dir-empty h2')).toHaveText(c.empty);
      await ctx.close();
    }
  });
});
