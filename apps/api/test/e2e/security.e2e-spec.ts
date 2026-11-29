import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/** Security review (Phase 6): cross-tenant IDOR probes + upload hardening. */
describe('Security: tenant isolation (IDOR) and upload handling (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );

  async function setup(email: string, name: string) {
    const user = await registerAndLogin(t.http, email);
    const rest = await createRestaurant(t.http, user.accessToken, name);
    const auth = `Bearer ${user.accessToken}`;
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'Main' }).expect(201)).body;
    const category = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'Mains' }).expect(201)).body;
    const product = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${category.id}/products`)
      .set('Authorization', auth).send({ name: 'Dish', basePrice: 10 }).expect(201)).body;
    const variant = (await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/variants`)
      .set('Authorization', auth).send({ name: 'Large', price: 15 }).expect(201)).body;
    const theme = (await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth).send({ name: 'Theme', settings: { primary: '#000' } }).expect(201)).body;
    return { rest, auth, menu, category, product, variant, theme };
  }

  it('cross-tenant probes on product/category/variant/menu all 404', async () => {
    const a = await setup('a@sec.com', 'Restaurant A');
    const b = await setup('b@sec.com', 'Restaurant B');

    // B's token, B's restaurant route, A's object ids -> never found, never touched
    await t.http.patch(`/api/v1/restaurants/${b.rest.id}/products/${a.product.id}`)
      .set('Authorization', b.auth).send({ name: 'pwned' }).expect(404);
    await t.http.delete(`/api/v1/restaurants/${b.rest.id}/products/${a.product.id}`)
      .set('Authorization', b.auth).expect(404);
    await t.http.get(`/api/v1/restaurants/${b.rest.id}/categories/${a.category.id}/products`)
      .set('Authorization', b.auth).expect(404);
    await t.http.patch(`/api/v1/restaurants/${b.rest.id}/variants/${a.variant.id}`)
      .set('Authorization', b.auth).send({ price: 0 }).expect(404);
    await t.http.delete(`/api/v1/restaurants/${b.rest.id}/menus/${a.menu.id}`)
      .set('Authorization', b.auth).expect(404);

    // A's product is untouched
    const stillThere = await t.http.get(`/api/v1/restaurants/${a.rest.id}/categories/${a.category.id}/products`)
      .set('Authorization', a.auth).expect(200);
    expect(stillThere.body[0].name).toBe('Dish');
  });

  it('cannot attach another tenant\'s theme to a menu (IDOR on themeId)', async () => {
    const a = await setup('a@sec.com', 'Restaurant A');
    const b = await setup('b@sec.com', 'Restaurant B');
    await t.http.patch(`/api/v1/restaurants/${b.rest.id}/menus/${b.menu.id}`)
      .set('Authorization', b.auth).send({ themeId: a.theme.id }).expect(404);
  });

  it('upload: spoofed image mimetype with non-image content is rejected by magic-byte check', async () => {
    const { rest, auth } = await setup('up@sec.com', 'Upload Co');
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', Buffer.from('<html><body>not an image</body></html>'), { filename: 'fake.png', contentType: 'image/png' })
      .expect(400);
    expect(res.body.code).toBe('UPLOAD_CONTENT_INVALID');
  });

  it('upload: over-5MB file is rejected at the multipart layer before buffering', async () => {
    const { rest, auth } = await setup('big@sec.com', 'Big Co');
    // Valid PNG magic + 6MB of padding
    const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024, 1)]);
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', big, { filename: 'big.png', contentType: 'image/png' });
    expect([400, 413]).toContain(res.status);
  });

  it('webhook without any hmac query param is rejected, not processed', async () => {
    const res = await t.http.post('/api/v1/billing/webhooks/paymob').send({ obj: { success: true } });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('WEBHOOK_HMAC_INVALID'); // rejected before any state change
  });

  it('JWT-protected routes reject garbage tokens; health stays public', async () => {
    await t.http.get('/api/v1/restaurants').set('Authorization', 'Bearer garbage').expect(401);
    await t.http.get('/api/v1/health').expect(200);
    await t.http.get('/api/v1/health/ready').expect(200);
  });
});
