import { test, expect } from '@playwright/test';

const API = 'http://localhost:3001/api/v1';
const PAYLOAD = '</script><script>alert(1)</script>';
const PRODUCT_PAYLOAD = '</script><script>alert(2)</script>';

/**
 * The JSON-LD block is injected raw, so a tenant-controlled name must never be
 * able to close the <script> element. Before the fix, a restaurant called
 * `</script><script>alert(1)</script>` produced a live second script element on
 * its own public menu and on the public directory.
 *
 * Note: `</script><script>` appears in every Next page as the boundary between
 * its own inline bootstrap scripts, so the assertions are about the injected
 * payload (`<script>alert(`), the script count against a control page, and the
 * JSON-LD still parsing back to the original text.
 */
test.describe('JSON-LD cannot be broken out of by tenant text', () => {
  let evilSlug = '';
  let controlSlug = '';
  let evilName = '';
  let evilProduct = '';

  async function seed(request: import('@playwright/test').APIRequestContext, name: string, product: string) {
    const email = `pw-seo-${Math.random().toString(36).slice(2)}@test.com`;
    await request.post(`${API}/auth/register`, { data: { email, password: 'password123', name: 'PW SEO' } });
    const login = await (await request.post(`${API}/auth/login`, { data: { email, password: 'password123' } })).json();
    const headers = { authorization: `Bearer ${login.accessToken}` };
    const rest = await (await request.post(`${API}/restaurants`, { headers, data: { name } })).json();
    expect(rest.slug, `restaurant created for ${name}`).toBeTruthy();
    const menu = await (await request.post(`${API}/restaurants/${rest.id}/menus`, { headers, data: { name: 'المنيو' } })).json();
    const cat = await (await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/categories`, { headers, data: { name: 'أطباق' } })).json();
    await request.post(`${API}/restaurants/${rest.id}/categories/${cat.id}/products`, { headers, data: { name: product, basePrice: 60 } });
    const th = await request.post(`${API}/restaurants/${rest.id}/themes`, { headers, data: { name: 'classic', settings: { template: 'classic' } } });
    const themeId = (await th.json()).id;
    await request.patch(`${API}/restaurants/${rest.id}/menus/${menu.id}`, { headers, data: { themeId } });
    await request.post(`${API}/restaurants/${rest.id}/menus/${menu.id}/publish`, { headers });
    return rest.slug as string;
  }

  test.beforeAll(async ({ request }) => {
    const tag = Date.now();
    // The slug is generated from the name, so the payload carries a unique tail
    // to keep the slug unique and non-empty.
    evilName = `${PAYLOAD} مطعم ${tag}`;
    evilProduct = `${PRODUCT_PAYLOAD} طبق ${tag}`;
    evilSlug = await seed(request, evilName, evilProduct);
    controlSlug = await seed(request, `مطعم عادي ${tag}`, `طبق عادي ${tag}`);
  });

  test('the public menu HTML carries the names escaped and no extra script element', async ({ request }) => {
    const evilHtml = await (await request.get(`/m/${evilSlug}`)).text();
    const controlHtml = await (await request.get(`/m/${controlSlug}`)).text();

    // nothing the payload wanted to run survived as markup
    expect(evilHtml).not.toContain('<script>alert(');
    expect(evilHtml).not.toContain('alert(1)</script>');

    // the same number of script elements as an ordinary restaurant's page
    const count = (html: string) => (html.match(/<script/gi) ?? []).length;
    expect(count(evilHtml)).toBe(count(controlHtml));

    // and the JSON-LD still holds the real value, byte for byte
    const block = evilHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(block, 'one JSON-LD block').not.toBeNull();
    const jsonLd = JSON.parse(block![1]);
    expect(jsonLd.name).toBe(evilName);
    expect(jsonLd.hasMenu.hasMenuSection[0].hasMenuItem[0].name).toBe(evilProduct);
  });

  test('a browser on that page runs no injected script', async ({ page }) => {
    const dialogs: string[] = [];
    page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
    await page.goto(`/m/${evilSlug}`);
    await page.waitForSelector('.menu-hero, main', { timeout: 15_000 });
    await page.waitForTimeout(800);
    expect(dialogs).toEqual([]);
    const scripts = await page.evaluate(() => document.scripts.length);
    await page.goto(`/m/${controlSlug}`);
    await page.waitForSelector('.menu-hero, main', { timeout: 15_000 });
    await page.waitForTimeout(800);
    const controlScripts = await page.evaluate(() => document.scripts.length);
    expect(scripts).toBe(controlScripts);
    await page.goto(`/m/${evilSlug}`);
    await page.waitForSelector('.menu-hero, main', { timeout: 15_000 });
    const parsed = await page.evaluate(() => {
      const el = document.querySelector('script[type="application/ld+json"]');
      return el ? JSON.parse(el.textContent || '{}') : null;
    });
    expect(parsed?.name).toBe(evilName);
  });

  test('the public directory escapes the same names', async ({ request }) => {
    const html = await (await request.get('/?q=' + encodeURIComponent(String(Date.now()).slice(0, 4)))).text();
    expect(html).not.toContain('<script>alert(');
    const block = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    expect(block).not.toBeNull();
    JSON.parse(block![1]);
  });
});
