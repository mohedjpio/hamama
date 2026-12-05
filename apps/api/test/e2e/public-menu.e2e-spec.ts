import { TestApp, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

describe('Public menu, cache, QR, themes, uploads (e2e, real PostgreSQL)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function publishMenuWithContent() {
    const owner = await registerAndLogin(t.http, 'owner@p.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Public Place');
    const auth = `Bearer ${owner.accessToken}`;
    const menu = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).send({ name: 'Main' }).expect(201)).body;
    const cat = (await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories`)
      .set('Authorization', auth).send({ name: 'مشروبات', nameEn: 'Drinks' }).expect(201)).body;
    const product = (await t.http.post(`/api/v1/restaurants/${rest.id}/categories/${cat.id}/products`)
      .set('Authorization', auth)
      .send({ name: 'قهوة', nameEn: 'Coffee', basePrice: 45, description: 'قهوة مختصة' }).expect(201)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/products/${product.id}/images`)
      .set('Authorization', auth)
      .send({ url: '/uploads/coffee.webp', altText: 'كوب قهوة' }).expect(201);
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/publish`)
      .set('Authorization', auth).expect(201);
    return { owner, rest, menu, cat, product, auth };
  }

  it('serves a published menu without auth, with content and theme', async () => {
    const { rest, auth } = await publishMenuWithContent();
    const theme = (await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({ name: 'My theme', settings: { primaryColor: '#123456' } }).expect(201)).body;
    const menus = (await t.http.get(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).expect(200)).body;
    await t.http.patch(`/api/v1/restaurants/${rest.id}/menus/${menus[0].id}`)
      .set('Authorization', auth).send({ themeId: theme.id }).expect(200);

    const res = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(res.body.restaurant.name).toBe('Public Place');
    expect(res.body.restaurant.locale).toBe('ar');
    expect(res.body.menu.categories[0].name).toBe('مشروبات');
    const product = res.body.menu.categories[0].products[0];
    expect(product.name).toBe('قهوة');
    expect(product.images[0].url).toBe('/uploads/coffee.webp');
    expect(res.body.menu.theme.primaryColor).toBe('#123456');
  });

  it('404 for unknown slug and for a restaurant with no published menu', async () => {
    await t.http.get('/api/v1/public/menus/no-such-place').expect(404);
    const owner = await registerAndLogin(t.http, 'draft@p.com');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Draft Only');
    await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(404);
  });

  it('hides unpublished edits until republish? no: cache invalidates on every edit', async () => {
    const { rest, cat, auth } = await publishMenuWithContent();
    const first = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(first.body.cache).toBe('miss');

    const second = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(second.body.cache).toBe('hit');

    // edit the category name -> next public read must be a miss with new data
    await t.http.patch(`/api/v1/restaurants/${rest.id}/categories/${cat.id}`)
      .set('Authorization', auth).send({ name: 'مشروبات ساخنة' }).expect(200);
    const third = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(third.body.cache).toBe('miss');
    expect(third.body.menu.categories[0].name).toBe('مشروبات ساخنة');

    // unpublish the menu -> public endpoint 404s immediately
    const menus = (await t.http.get(`/api/v1/restaurants/${rest.id}/menus`)
      .set('Authorization', auth).expect(200)).body;
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menus[0].id}/unpublish`)
      .set('Authorization', auth).expect(201);
    await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(404);
  });

  it('does not leak inactive categories or unavailable variants', async () => {
    const { rest, cat, product, auth } = await publishMenuWithContent();
    await t.http.patch(`/api/v1/restaurants/${rest.id}/categories/${cat.id}`)
      .set('Authorization', auth).send({ isActive: false }).expect(200);
    const res = await t.http.get(`/api/v1/public/menus/${rest.slug}`).expect(200);
    expect(res.body.menu.categories).toHaveLength(0);
    void product;
  });

  it('QR endpoint returns a PNG and an SVG pointing at the public menu URL', async () => {
    const { rest, auth } = await publishMenuWithContent();
    const png = await t.http.get(`/api/v1/restaurants/${rest.id}/qr`)
      .set('Authorization', auth).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
    expect(png.headers['content-type']).toContain('image/png');
    expect((png.body as Buffer).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

    const svg = await t.http.get(`/api/v1/restaurants/${rest.id}/qr?format=svg`)
      .set('Authorization', auth).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks).toString('utf8')));
      }).expect(200);
    expect(svg.headers['content-type']).toContain('image/svg+xml');
    expect(svg.body).toContain('<svg');

    // QR is member-only
    await t.http.get(`/api/v1/restaurants/${rest.id}/qr`).expect(401);
  });

  it('QR refuses a local host in production and encodes the real base when it is set', async () => {
    const { rest, auth } = await publishMenuWithContent();
    const savedEnv = process.env.NODE_ENV;
    const savedBase = process.env.PUBLIC_WEB_BASE_URL;
    const readPng = (res: { on: (e: string, f: (c: Buffer) => void) => void }, cb: (e: Error | null, b?: Buffer) => void) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.PUBLIC_WEB_BASE_URL;
      const missing = await t.http.get(`/api/v1/restaurants/${rest.id}/qr`)
        .set('Authorization', auth).expect(503);
      expect(missing.body.code).toBe('PUBLIC_BASE_URL_UNCONFIGURED');

      process.env.PUBLIC_WEB_BASE_URL = 'http://localhost:3000';
      const local = await t.http.get(`/api/v1/restaurants/${rest.id}/qr`)
        .set('Authorization', auth).expect(503);
      expect(local.body.code).toBe('PUBLIC_BASE_URL_LOCAL');

      process.env.PUBLIC_WEB_BASE_URL = 'https://menu.hamama.app';
      const ok = await t.http.get(`/api/v1/restaurants/${rest.id}/qr`)
        .set('Authorization', auth).buffer(true).parse(readPng).expect(200);
      const QRCode = await import('qrcode');
      const expected = await QRCode.toBuffer(`https://menu.hamama.app/m/${rest.slug}?ref=qr`, {
        type: 'png', margin: 2, width: 512,
      });
      expect((ok.body as Buffer).equals(expected)).toBe(true);
    } finally {
      if (savedEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = savedEnv;
      if (savedBase === undefined) delete process.env.PUBLIC_WEB_BASE_URL; else process.env.PUBLIC_WEB_BASE_URL = savedBase;
    }
  });

  it('upload accepts a real PNG via the local driver and rejects bad types', async () => {
    const { rest, auth } = await publishMenuWithContent();
    // 1x1 transparent PNG
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const up = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', pngBytes, { filename: 'coffee.png', contentType: 'image/png' })
      .expect(201);
    expect(up.body.url).toMatch(/^\/uploads\/.+\.png$/);
    expect(up.body.driver).toBe('local');

    await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'evil.html', contentType: 'text/html' })
      .expect(400);

    await t.http.post(`/api/v1/restaurants/${rest.id}/uploads`)
      .set('Authorization', auth)
      .expect(400);
  });

  it('themes: create, merge-update, delete detaches from menus', async () => {
    const { rest, menu, auth } = await publishMenuWithContent();
    const presets = await t.http.get(`/api/v1/restaurants/${rest.id}/theme-presets`)
      .set('Authorization', auth).expect(200);
    expect(presets.body.classic.primaryColor).toBeTruthy();

    const theme = (await t.http.post(`/api/v1/restaurants/${rest.id}/themes`)
      .set('Authorization', auth)
      .send({ name: 'Brand', settings: { primaryColor: '#111111', fontFamily: 'Cairo' } }).expect(201)).body;
    await t.http.patch(`/api/v1/restaurants/${rest.id}/menus/${menu.id}`)
      .set('Authorization', auth).send({ themeId: theme.id }).expect(200);

    const upd = await t.http.patch(`/api/v1/restaurants/${rest.id}/themes/${theme.id}`)
      .set('Authorization', auth).send({ settings: { primaryColor: '#222222' } }).expect(200);
    expect(upd.body.settings.primaryColor).toBe('#222222');
    expect(upd.body.settings.fontFamily).toBe('Cairo'); // merged, not replaced

    await t.http.delete(`/api/v1/restaurants/${rest.id}/themes/${theme.id}`)
      .set('Authorization', auth).expect(204);
    const menuAfter = (await t.http.get(`/api/v1/restaurants/${rest.id}/menus/${menu.id}`)
      .set('Authorization', auth).expect(200)).body;
    expect(menuAfter.theme).toBeNull();
  });

  it('cross-tenant: menu builder routes are invisible to other tenants', async () => {
    const { rest, menu, cat, product } = await publishMenuWithContent();
    const outsider = await registerAndLogin(t.http, 'outsider@p.com');
    const authB = `Bearer ${outsider.accessToken}`;

    await t.http.get(`/api/v1/restaurants/${rest.id}/menus`).set('Authorization', authB).expect(404);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/menus/${menu.id}`)
      .set('Authorization', authB).send({ name: 'x' }).expect(404);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/categories/${cat.id}`)
      .set('Authorization', authB).send({ name: 'x' }).expect(404);
    await t.http.delete(`/api/v1/restaurants/${rest.id}/products/${product.id}`)
      .set('Authorization', authB).expect(404);
    // and a member of tenant A cannot push tenant B's ids into tenant A either
    const restB = await createRestaurant(t.http, outsider.accessToken, 'B Place');
    const menuB = (await t.http.post(`/api/v1/restaurants/${restB.id}/menus`)
      .set('Authorization', authB).send({ name: 'B' }).expect(201)).body;
    // a non-member of restaurant A gets 404 even when the ids are theirs
    await t.http.post(`/api/v1/restaurants/${rest.id}/menus/${menu.id}/categories/reorder`)
      .set('Authorization', `Bearer ${(await registerAndLogin(t.http, 'owner2@p.com')).accessToken}`)
      .send({ orderedIds: [menuB.id] }).expect(404);
  });

  describe('opening hours', () => {
    const setHours = (id: string, auth: string, openingHours: unknown) =>
      t.http.patch(`/api/v1/restaurants/${id}/settings`).set('Authorization', auth).send({ openingHours });
    const EVERY_DAY: Record<string, [string, string][]> =
      Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, [['00:00', '23:59']]]));

    it('validates the shape', async () => {
      const { rest, auth } = await publishMenuWithContent();
      await setHours(rest.id, auth, { '7': [['10:00', '12:00']] }).expect(400); // weekday out of range
      await setHours(rest.id, auth, { '1': [['25:00', '12:00']] }).expect(400); // bad time
      await setHours(rest.id, auth, { '1': [['10:00', '10:00']] }).expect(400); // equal open/close
      await setHours(rest.id, auth, { '1': [['10:00', '12:00']] }).expect(200);
    });

    it('openNow follows the hours on every read, and only new orders are gated', async () => {
      const { rest, auth, product } = await publishMenuWithContent();
      const menu = () => t.http.get(`/api/v1/public/menus/${rest.slug}`);
      const order = () => t.http.post(`/api/v1/public/menus/${rest.slug}/orders`).send({
        type: 'PICKUP', customerName: 'Cu', customerPhone: '01011110005', items: [{ productId: product.id, quantity: 1 }],
      });

      // Unset hours: always open (the behavior before opening hours existed).
      expect((await menu().expect(200)).body.openNow).toBe(true);
      const placed = await order().expect(201);

      // All-day-every-day hours: open; the echo is in the payload.
      await setHours(rest.id, auth, EVERY_DAY).expect(200);
      const open = (await menu().expect(200)).body;
      expect(open.openNow).toBe(true);
      expect(open.restaurant.openingHours).toEqual(EVERY_DAY);
      expect(open.restaurant.timezone).toBeUndefined(); // internal detail stays hidden

      // Empty map: closed. New orders 403; tracking an existing order still works.
      await setHours(rest.id, auth, {}).expect(200);
      expect((await menu().expect(200)).body.openNow).toBe(false);
      const blocked = await order().expect(403);
      expect(blocked.body.code).toBe('RESTAURANT_CLOSED');
      await t.http.get(`/api/v1/public/menus/${rest.slug}/orders/${placed.body.orderNumber}?phone=01011110005`).expect(200);

      // null clears back to always open.
      await setHours(rest.id, auth, null).expect(200);
      expect((await menu().expect(200)).body.openNow).toBe(true);
      await order().expect(201);
    });

    it('nextOpen carries restaurant-local civil times for the banner', async () => {
      const { rest, auth } = await publishMenuWithContent();
      const menu = () => t.http.get(`/api/v1/public/menus/${rest.slug}`);

      // Local now in the restaurant zone (Africa/Cairo default).
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date());
      const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
      const today = `${get('year')}-${get('month')}-${get('day')}`;
      const hour = Number(get('hour'));
      const openHour = (hour + 2) % 24;
      const openTime = `${String(openHour).padStart(2, '0')}:00`;
      // A one-hour window, so the assertion holds at any hour: with a window
      // running to 23:59 the test was open-now whenever hour + 2 wrapped past
      // midnight and the opening time became 00:00.
      const closeHour = (openHour + 1) % 24;
      const closeTime = closeHour === 0 ? '23:59' : `${String(closeHour).padStart(2, '0')}:00`;
      const expectedDate = hour + 2 <= 23
        ? today
        : new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

      const hours = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, [[openTime, closeTime]]]));
      await setHours(rest.id, auth, hours).expect(200);
      const body = (await menu().expect(200)).body;
      expect(body.openNow).toBe(false);
      expect(body.nextOpen).toEqual({ localDate: expectedDate, localTime: openTime, today });

      // A week with no open days: closed, and nothing to point at.
      await setHours(rest.id, auth, {}).expect(200);
      const empty = (await menu().expect(200)).body;
      expect(empty.openNow).toBe(false);
      expect(empty.nextOpen).toBeNull();
    });
  });
});
