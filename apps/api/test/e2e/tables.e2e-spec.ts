import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin } from './app.helper';

/**
 * Dine-in tables: owner-only management (add, rename, remove, reorder), staff
 * read access, tenant isolation, and the QR that carries the table token.
 */
describe('Dining tables (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@tables.test', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Table Bistro');
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
    const add = (name: string, capacity?: number) =>
      t.http.post(`/api/v1/restaurants/${rest.id}/tables`).set(auth(owner.accessToken)).send({ name, ...(capacity ? { capacity } : {}) });
    return { owner, rest, auth, add };
  }

  it('creates tables and lists them in the owner\'s order', async () => {
    const { owner, rest, auth, add } = await setup();
    const first = await add('طاولة 1', 4);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ name: 'طاولة 1', capacity: 4, sortOrder: 0 });
    expect(typeof first.body.token).toBe('string');
    expect(first.body.token.length).toBeGreaterThan(15);

    const second = await add('طاولة 2');
    expect(second.body.sortOrder).toBe(1);

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/tables`).set(auth(owner.accessToken));
    expect(list.status).toBe(200);
    expect(list.body.map((x: { name: string }) => x.name)).toEqual(['طاولة 1', 'طاولة 2']);
  });

  it('refuses a second table with the same name', async () => {
    const { add } = await setup();
    expect((await add('T4')).status).toBe(201);
    const dup = await add('T4');
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('TABLE_NAME_TAKEN');
  });

  it('renames a table, keeps its token, and clears the capacity', async () => {
    const { auth, add, rest, owner } = await setup();
    const table = (await add('T1', 6)).body;

    const renamed = await t.http.patch(`/api/v1/restaurants/${rest.id}/tables/${table.id}`)
      .set(auth(owner.accessToken)).send({ name: 'Terrace 1', capacity: null });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Terrace 1', capacity: null });
    // The QR already printed on the table must keep working after a rename.
    expect(renamed.body.token).toBe(table.token);
  });

  it('removes a table', async () => {
    const { auth, add, rest, owner } = await setup();
    const table = (await add('T1')).body;
    const del = await t.http.delete(`/api/v1/restaurants/${rest.id}/tables/${table.id}`).set(auth(owner.accessToken));
    expect(del.status).toBe(200);
    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/tables`).set(auth(owner.accessToken));
    expect(list.body).toHaveLength(0);
  });

  it('reorders the floor and persists the new order', async () => {
    const { auth, add, rest, owner } = await setup();
    const a = (await add('A')).body;
    const b = (await add('B')).body;
    const c = (await add('C')).body;

    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/tables/reorder`)
      .set(auth(owner.accessToken)).send({ orderedIds: [c.id, a.id, b.id] });
    expect(res.status).toBe(201);
    expect(res.body.map((x: { name: string }) => x.name)).toEqual(['C', 'A', 'B']);

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/tables`).set(auth(owner.accessToken));
    expect(list.body.map((x: { name: string }) => x.name)).toEqual(['C', 'A', 'B']);
  });

  it('refuses a reorder that names a table of another restaurant', async () => {
    const { add, rest, owner, auth } = await setup();
    const mine = (await add('A')).body;

    const other = await registerAndLogin(t.http, 'owner@other.test', 'Other');
    const otherRest = await createRestaurant(t.http, other.accessToken, 'Other Bistro');
    const theirs = await t.http.post(`/api/v1/restaurants/${otherRest.id}/tables`)
      .set('Authorization', `Bearer ${other.accessToken}`).send({ name: 'X' });
    expect(theirs.status).toBe(201);

    const res = await t.http.post(`/api/v1/restaurants/${rest.id}/tables/reorder`)
      .set(auth(owner.accessToken)).send({ orderedIds: [mine.id, theirs.body.id] });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('REORDER_IDS_INVALID');
  });

  it('keeps management owner-only but lets the cashier read the floor', async () => {
    const { add, rest, owner, auth } = await setup();
    const table = (await add('A')).body;
    const cashier = await addStaff(t, rest.id, 'CASHIER');

    const created = await t.http.post(`/api/v1/restaurants/${rest.id}/tables`)
      .set('Authorization', `Bearer ${cashier.accessToken}`).send({ name: 'B' });
    expect(created.status).toBe(403);

    const patched = await t.http.patch(`/api/v1/restaurants/${rest.id}/tables/${table.id}`)
      .set('Authorization', `Bearer ${cashier.accessToken}`).send({ name: 'Z' });
    expect(patched.status).toBe(403);

    const removed = await t.http.delete(`/api/v1/restaurants/${rest.id}/tables/${table.id}`)
      .set('Authorization', `Bearer ${cashier.accessToken}`);
    expect(removed.status).toBe(403);

    const reordered = await t.http.post(`/api/v1/restaurants/${rest.id}/tables/reorder`)
      .set('Authorization', `Bearer ${cashier.accessToken}`).send({ orderedIds: [table.id] });
    expect(reordered.status).toBe(403);

    const list = await t.http.get(`/api/v1/restaurants/${rest.id}/tables`)
      .set('Authorization', `Bearer ${cashier.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
  });

  it('hides another restaurant\'s table behind a 404', async () => {
    const { add, rest } = await setup();
    const table = (await add('A')).body;

    const other = await registerAndLogin(t.http, 'owner@outsider.test', 'Outsider');
    const otherRest = await createRestaurant(t.http, other.accessToken, 'Outsider Bistro');
    const authOther = { Authorization: `Bearer ${other.accessToken}` };

    const patch = await t.http.patch(`/api/v1/restaurants/${otherRest.id}/tables/${table.id}`)
      .set(authOther).send({ name: 'hijacked' });
    expect(patch.status).toBe(404);
    expect(patch.body.code).toBe('TABLE_NOT_FOUND');

    const del = await t.http.delete(`/api/v1/restaurants/${otherRest.id}/tables/${table.id}`).set(authOther);
    expect(del.status).toBe(404);

    const qr = await t.http.get(`/api/v1/restaurants/${otherRest.id}/tables/${table.id}/qr?format=json`).set(authOther);
    expect(qr.status).toBe(404);

    // The list of the other restaurant stays empty.
    const list = await t.http.get(`/api/v1/restaurants/${otherRest.id}/tables`).set(authOther);
    expect(list.body).toHaveLength(0);
  });

  it('rotates the printed code on demand, owner only, and the old one stops working', async () => {
    const { add, rest, owner, auth } = await setup();
    const table = (await add('T1')).body;

    const before = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/${table.id}/qr?format=json`)
      .set(auth(owner.accessToken));
    expect(before.body.url).toContain(`t=${table.token}`);

    const cashier = await addStaff(t, rest.id, 'CASHIER');
    const denied = await t.http.post(`/api/v1/restaurants/${rest.id}/tables/${table.id}/rotate-token`)
      .set('Authorization', `Bearer ${cashier.accessToken}`);
    expect(denied.status).toBe(403);

    const rotated = await t.http.post(`/api/v1/restaurants/${rest.id}/tables/${table.id}/rotate-token`)
      .set(auth(owner.accessToken));
    expect(rotated.status).toBe(201);
    expect(rotated.body.token).not.toBe(table.token);
    expect(rotated.body.name).toBe('T1');

    const after = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/${table.id}/qr?format=json`)
      .set(auth(owner.accessToken));
    expect(after.body.url).toContain(`t=${rotated.body.token}`);
    expect(after.body.url).not.toContain(`t=${table.token}`);
  });

  it('encodes the public menu URL with the table token, and the QR differs per table', async () => {
    const { add, rest, owner, auth } = await setup();
    const a = (await add('A')).body;
    const b = (await add('B')).body;

    const json = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/${a.id}/qr?format=json`)
      .set(auth(owner.accessToken));
    expect(json.status).toBe(200);
    expect(json.body.name).toBe('A');
    expect(json.body.url).toContain(`/m/${rest.slug}`);
    expect(json.body.url).toContain(`t=${a.token}`);

    const svgA = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/${a.id}/qr`)
      .set(auth(owner.accessToken));
    const svgB = await t.http.get(`/api/v1/restaurants/${rest.id}/tables/${b.id}/qr`)
      .set(auth(owner.accessToken));
    expect(svgA.status).toBe(200);
    expect(svgA.headers['content-type']).toContain('image/svg+xml');
    // supertest leaves an SVG body as a Buffer, so read it either way.
    const textA = svgA.text ?? svgA.body.toString('utf8');
    const textB = svgB.text ?? svgB.body.toString('utf8');
    expect(textA).toContain('<svg');
    expect(textA).not.toBe(textB);
  });
});
