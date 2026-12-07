import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';

/**
 * The Content-Security-Policy is the second line of defence behind the JSON-LD
 * escaping (e2e/seo-jsonld.spec.ts): if tenant text ever breaks out into markup
 * again, script-src has to stop it from running.
 *
 * These assertions fail if the policy goes back to 'unsafe-inline' or
 * 'unsafe-eval' for scripts, if the nonce stops being per-request, or if a page
 * stops rendering under the policy.
 */
test.describe('Content-Security-Policy', () => {
  const policyOf = (headers: Record<string, string>) =>
    headers['content-security-policy'] ?? '';

  const directive = (policy: string, name: string) =>
    policy.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';

  test('script-src is nonce-based: no unsafe-inline, no unsafe-eval', async ({ request }) => {
    const res = await request.get('/login');
    expect(res.ok()).toBe(true);
    const policy = policyOf(res.headers());
    expect(policy, 'CSP header on a page response').not.toBe('');

    const scriptSrc = directive(policy, 'script-src');
    expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=_-]+'/);
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");

    expect(directive(policy, 'object-src')).toBe("object-src 'none'");
    expect(directive(policy, 'base-uri')).toBe("base-uri 'self'");
    expect(directive(policy, 'frame-ancestors')).not.toBe('');
  });

  test('the nonce changes per request and every inline script carries it', async ({ request }) => {
    const first = await request.get('/login');
    const second = await request.get('/login');
    const nonceOf = (policy: string) => policy.match(/'nonce-([A-Za-z0-9+/=_-]+)'/)?.[1] ?? '';

    const nonceOne = nonceOf(policyOf(first.headers()));
    const nonceTwo = nonceOf(policyOf(second.headers()));
    expect(nonceOne).not.toBe('');
    expect(nonceOne).not.toBe(nonceTwo);

    const html = await first.text();
    const tags = html.match(/<script[^>]*>/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    const withoutNonce = tags.filter((t) => !t.includes('nonce='));
    expect(withoutNonce, 'script tags rendered without the request nonce').toEqual([]);
    const wrongNonce = tags.filter((t) => !t.includes(`nonce="${nonceOne}"`));
    expect(wrongNonce, 'script tags with a nonce other than the header nonce').toEqual([]);
  });

  test('the public menu and the dashboard render under the policy with no violations', async ({ page, request }) => {
    // one published restaurant, so the menu page is a real tenant page
    const email = `pw-csp-${Date.now()}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW CSP' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const restaurantName = `مطعم سياسة ${Date.now()}`;
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name: restaurantName } })).json();
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: 'كشري', basePrice: 55 } });
    expect((await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers })).ok()).toBe(true);

    // collect every violation the browser reports, plus console errors
    await page.addInitScript(() => {
      (window as unknown as { __csp: string[] }).__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        (window as unknown as { __csp: string[] }).__csp.push(`${e.effectiveDirective}: ${e.blockedURI}`);
      });
    });
    const consoleErrors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + String(e).slice(0, 300)));

    // React attaches a fiber to every element it hydrates; if the nonce were
    // missing or wrong the inline bootstrap would be blocked and the server
    // HTML would stay inert, with no fiber on any node.
    const hydrated = () =>
      page.evaluate(() => {
        const el = document.querySelector('body *');
        return el ? Object.keys(el).some((k) => k.startsWith('__reactFiber$')) : false;
      });

    await page.goto(`/m/${rest.slug}`);
    await expect(page.locator('.menu-hero, main').first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);
    expect(await hydrated(), 'public menu hydrated (client scripts ran)').toBe(true);

    await page.goto('/login');
    await page.fill('input[type=email]', email);
    await page.fill('input[type=password]', 'password123');
    await page.click('button:has-text("دخول")');
    await page.waitForURL(/dashboard|admin/, { timeout: 20_000 });

    await page.goto(`/dashboard/restaurants/${rest.id}`);
    await expect(page.getByText(restaurantName).first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(800);
    expect(await hydrated(), 'dashboard hydrated (client scripts ran)').toBe(true);

    const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect(violations, 'CSP violations reported by the browser').toEqual([]);
    expect(consoleErrors, 'console errors while the pages ran').toEqual([]);
  });
});
