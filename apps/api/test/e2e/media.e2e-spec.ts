import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

// Real 1x1 transparent PNG.
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function fakePngOfSize(bytes: number): Buffer {
  const buf = Buffer.alloc(bytes);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

async function setup(t: TestApp, email = 'owner@m.com') {
  const owner = await registerAndLogin(t.http, email);
  const rest = await createRestaurant(t.http, owner.accessToken, `Place ${email}`);
  const auth = `Bearer ${owner.accessToken}`;
  return { owner, rest, auth };
}

async function setupPublishedMenu(t: TestApp) {
  const { owner, rest, auth } = await setup(t);
  const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
    .set('Authorization', auth).send({ name: 'Main' }).expect(201)).body;
  const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
    .set('Authorization', auth).send({ name: 'Mains' }).expect(201)).body;
  const product = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
    .set('Authorization', auth).send({ name: 'Kofta', basePrice: 85 }).expect(201)).body;
  await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`)
    .set('Authorization', auth).expect(201);
  return { owner, rest, auth, menu, cat, product };
}

describe('Media uploads, storage quota, logo & themes (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  it('uploads a valid PNG and tracks usage', async () => {
    const { rest, auth } = await setup(t);
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=product`)
      .set('Authorization', auth)
      .attach('file', PNG_1PX, 'dish.png')
      .expect(201);
    expect(res.body.url).toMatch(/^\/uploads\/.+\.png$/);
    expect(res.body.driver).toBe('local');
    expect(res.body.usedBytes).toBeGreaterThan(0);
    expect(res.body.quotaBytes).toBe(200 * 1024 * 1024);

    const usage = await t.http.get(`/api/v1/restaurants/${rest.id}/uploads/usage`)
      .set('Authorization', auth).expect(200);
    expect(usage.body.usedBytes).toBe(res.body.usedBytes);
  });

  it('rejects non-image types and fake image content', async () => {
    const { rest, auth } = await setup(t);
    const txt = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', Buffer.from('hello'), 'note.txt')
      .expect(400);
    expect(txt.body.code).toBe('UPLOAD_TYPE_INVALID');

    const fake = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', Buffer.from('not a real png at all'), 'fake.png')
      .expect(400);
    expect(fake.body.code).toBe('UPLOAD_CONTENT_INVALID');
  });

  it('enforces the plan storage quota', async () => {
    const { rest, auth } = await setup(t);
    await t.prisma.plan.update({ where: { code: 'starter' }, data: { maxStorageMb: 1 } });

    const halfMb = fakePngOfSize(600 * 1024);
    await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', halfMb, 'a.png')
      .expect(201);

    const over = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', halfMb, 'b.png')
      .expect(403);
    expect(over.body.code).toBe('STORAGE_QUOTA_EXCEEDED');
  });

  it('caps photos per product by plan and frees quota on removal', async () => {
    const { rest, auth, cat, product } = await setupPublishedMenu(t);

    // starter cap is 3 photos per product
    for (let i = 0; i < 3; i++) {
      await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/images`)
        .set('Authorization', auth).send({ url: `/uploads/img-${i}.png` }).expect(201);
    }
    const fourth = await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/images`)
      .set('Authorization', auth).send({ url: '/uploads/img-3.png' }).expect(403);
    expect(fourth.body.code).toBe('PRODUCT_IMAGE_LIMIT');

    // upload a real file, attach it to a fresh product, then remove -> quota freed
    const product2 = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth).send({ name: 'Kebab', basePrice: 120 }).expect(201)).body;
    const up = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=product`)
      .set('Authorization', auth)
      .attach('file', fakePngOfSize(100 * 1024), 'photo.png')
      .expect(201);
    const img = (await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product2.id}/images`)
      .set('Authorization', auth).send({ url: up.body.url })
      .expect(201)).body;

    let usage = (await t.http.get(`/api/v1/restaurants/${rest.id}/uploads/usage`)
      .set('Authorization', auth).expect(200)).body;
    expect(usage.usedBytes).toBe(100 * 1024);

    await t.http.delete(`/api/v1/restaurants/${rest.id}/product-images/${img.id}`)
      .set('Authorization', auth).expect(204);
    usage = (await t.http.get(`/api/v1/restaurants/${rest.id}/uploads/usage`)
      .set('Authorization', auth).expect(200)).body;
    expect(usage.usedBytes).toBe(0);
  });

  it('sets and removes the restaurant logo; public menu exposes it', async () => {
    const { rest, auth } = await setupPublishedMenu(t);
    const up = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=logo`)
      .set('Authorization', auth)
      .attach('file', PNG_1PX, 'logo.png')
      .expect(201);

    await t.http.patch(`/api/v1/restaurants/${rest.id}/settings`)
      .set('Authorization', auth).send({ logoUrl: up.body.url }).expect(200);

    const pub = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(pub.body.restaurant.logoUrl).toBe(up.body.url);

    await t.http.patch(`/api/v1/restaurants/${rest.id}/settings`)
      .set('Authorization', auth).send({ logoUrl: null }).expect(200);
    const pub2 = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(pub2.body.restaurant.logoUrl).toBeNull();
  });

  it('a logo must be this restaurant\'s own upload; an absolute URL is still allowed', async () => {
    const a = await setup(t, 'owner-a@m.com');
    const b = await setup(t, 'owner-b@m.com');
    const upA = await t.http.post(`/api/v1/restaurants/${a.rest.id}/uploads?kind=logo`)
      .set('Authorization', a.auth)
      .attach('file', PNG_1PX, 'logo-a.png')
      .expect(201);

    // its own file: accepted
    await t.http.patch(`/api/v1/restaurants/${a.rest.id}/settings`)
      .set('Authorization', a.auth).send({ logoUrl: upA.body.url }).expect(200);

    // the same path on another restaurant: refused, and nothing is written
    const refused = await t.http.patch(`/api/v1/restaurants/${b.rest.id}/settings`)
      .set('Authorization', b.auth).send({ logoUrl: upA.body.url }).expect(400);
    expect(refused.body.code).toBe('LOGO_NOT_OWNED');
    expect(refused.body.message).toContain('this restaurant');
    const bSettings = (await t.http.get(`/api/v1/restaurants/${b.rest.id}`)
      .set('Authorization', b.auth).expect(200)).body.settings;
    expect(bSettings?.logoUrl ?? null).toBeNull();

    // a path nobody uploaded is refused too
    const madeUp = await t.http.patch(`/api/v1/restaurants/${b.rest.id}/settings`)
      .set('Authorization', b.auth).send({ logoUrl: '/uploads/not-a-real-file.png' }).expect(400);
    expect(madeUp.body.code).toBe('LOGO_NOT_OWNED');

    // an absolute URL is not a free pass: another tenant's file and an outside
    // host are both refused, because a logo must be a file this restaurant owns
    const otherTenant = await t.http.patch(`/api/v1/restaurants/${b.rest.id}/settings`)
      .set('Authorization', b.auth).send({ logoUrl: upA.body.url }).expect(400);
    expect(otherTenant.body.code).toBe('LOGO_NOT_OWNED');

    const outside = await t.http.patch(`/api/v1/restaurants/${b.rest.id}/settings`)
      .set('Authorization', b.auth).send({ logoUrl: 'https://example.com/tracker.png' }).expect(400);
    expect(outside.body.code).toBe('LOGO_NOT_OWNED');

    // the cloud driver hands back absolute URLs; one of this restaurant's own
    // assets passes whatever its absolute form is
    const cloudUrl = 'https://res.cloudinary.com/demo/image/upload/menusaas/own-logo.png';
    await t.prisma.mediaAsset.create({
      data: { restaurantId: b.rest.id, kind: 'logo', url: cloudUrl, bytes: 1024, mimeType: 'image/png' },
    });
    const ownAbsolute = await t.http.patch(`/api/v1/restaurants/${b.rest.id}/settings`)
      .set('Authorization', b.auth).send({ logoUrl: cloudUrl }).expect(200);
    expect(ownAbsolute.body.logoUrl).toBe(cloudUrl);
  });

  it('deleting an uploaded asset unreferences it and busts the public menu cache', async () => {
    const { rest, auth, product } = await setupPublishedMenu(t);
    const up = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=product`)
      .set('Authorization', auth)
      .attach('file', PNG_1PX, 'dish.png')
      .expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/images`)
      .set('Authorization', auth).send({ url: up.body.url }).expect(201);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/settings`)
      .set('Authorization', auth).send({ logoUrl: up.body.url }).expect(200);

    // warm the public cache: the logo is visible
    const warm = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(warm.body.restaurant.logoUrl).toBe(up.body.url);
    expect(await t.prisma.productImage.count({ where: { restaurantId: rest.id, url: up.body.url } })).toBe(1);

    // outright asset delete must unreference + invalidate immediately
    await t.http.delete(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth).query({ url: up.body.url }).expect(200);
    expect(await t.prisma.productImage.count({ where: { restaurantId: rest.id, url: up.body.url } })).toBe(0);
    const settings = await t.prisma.restaurantSetting.findUnique({ where: { restaurantId: rest.id } });
    expect(settings?.logoUrl).toBeNull();
    const after = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(after.body.restaurant.logoUrl).toBeNull();
    expect(after.body.cache).toBe('miss');
  });

  it('validates template ids, hex colors and contrast on themes', async () => {
    const { rest, auth } = await setupPublishedMenu(t);

    const badTemplate = await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({ name: 'x', settings: { template: 'nope' } }).expect(400);
    expect(badTemplate.body.code).toBe('THEME_TEMPLATE_INVALID');

    const badColor = await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({ name: 'x', settings: { primaryColor: 'red' } }).expect(400);
    expect(badColor.body.code).toBe('THEME_COLOR_INVALID');

    const unreadable = await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({ name: 'x', settings: { textColor: '#777777', backgroundColor: '#777777' } })
      .expect(400);
    expect(unreadable.body.code).toBe('THEME_CONTRAST_BLOCKED');

    const warn = await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({ name: 'w', settings: { textColor: '#8a8a8a', backgroundColor: '#ffffff' } })
      .expect(201);
    expect(warn.body.warnings.length).toBeGreaterThan(0);
  });

  it('persists template + colors and serves them on the public menu', async () => {
    const { rest, auth, menu } = await setupPublishedMenu(t);
    const theme = (await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({
        name: 'My style',
        settings: {
          template: 'grid',
          primaryColor: '#0f766e', backgroundColor: '#fbf7f0',
          textColor: '#1f2937', cardColor: '#ffffff',
        },
      })
      .expect(201)).body;
    expect(theme.warnings).toEqual([]);

    await t.http.patch(`/api/v1/restaurants/${rest.id}/menus/${menu.id}`)
      .set('Authorization', auth).send({ themeId: theme.id }).expect(200);

    const pub = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(pub.body.menu.theme.template).toBe('grid');
    expect(pub.body.menu.theme.primaryColor).toBe('#0f766e');

    // public payload carries product images for the templates to render
    expect(pub.body.menu.categories[0].products[0].images).toEqual([]);
  });

  it('never exposes unavailable products on the public menu', async () => {
    const { rest, auth, product } = await setupPublishedMenu(t);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/products/${product.id}`)
      .set('Authorization', auth).send({ isAvailable: false }).expect(200);
    const pub = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    const names = pub.body.menu.categories.flatMap((c: { products: { name: string }[] }) =>
      c.products.map((p) => p.name));
    expect(names).not.toContain('Kofta');
  });

  // The multipart mimetype is the client's claim. The controller sniffs the
  // header itself, so the check holds on every driver - the local one always
  // sniffed, the Cloudinary one (production) used to trust the claim.
  it('stores a file by its real type, not the declared one', async () => {
    const { rest, auth } = await setup(t);
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=product`)
      .set('Authorization', auth)
      .attach('file', PNG_1PX, { filename: 'dish.jpg', contentType: 'image/jpeg' });
    // eslint-disable-next-line no-console
    console.log('SNIFF png-declared-jpeg ->', res.status, res.body?.mimeType ?? res.body?.code);
    expect(res.status).toBe(201);
    expect(res.body.mimeType).toBe('image/png');
  });

  it('refuses content that is not an image whatever it claims to be', async () => {
    const { rest, auth } = await setup(t);
    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=product`)
      .set('Authorization', auth)
      .attach('file', Buffer.from('<html>not an image</html>'), { filename: 'x.png', contentType: 'image/png' });
    // eslint-disable-next-line no-console
    console.log('SNIFF html-declared-png ->', res.status, res.body?.code);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('UPLOAD_CONTENT_INVALID');
  });
});
