import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The server print queue with the browser as the printer: one job per order per
 * kind, any open dashboard page leases the next due job, two pages never print
 * the same check, and nothing is lost or doubled. Real Postgres, real HTTP.
 */
describe('Print queue (browser) (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@print.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Print Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@print.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@print.com');
    return { owner, rest, cashier, manager };
  }
  const base = (id: string) => `/api/v1/restaurants/${id}/print`;
  const mkOrder = (restaurantId: string, n: number, over: Record<string, unknown> = {}) =>
    t.prisma.order.create({
      data: {
        restaurantId, orderNumber: n, type: 'PICKUP', status: 'CONFIRMED', customerName: 'Mona', customerPhone: '01099887766',
        subtotal: 100, total: 100, currency: 'EGP', ...over,
      } as never,
    });
  const complete = (restId: string, orderId: string, who: { accessToken: string }) =>
    t.http.post(`/api/v1/restaurants/${restId}/orders/${orderId}/collect`).set('Authorization', bearer(who)).send({ collectedMethod: 'CASH' });
  const jobs = (where: Record<string, unknown> = {}) => t.prisma.printJob.findMany({ where: where as never, orderBy: { createdAt: 'asc' } });
  const claim = (restId: string, who: { accessToken: string }, tabId: string) =>
    t.http.post(`${base(restId)}/jobs/claim`).set('Authorization', bearer(who)).send({ tabId });
  const ack = (restId: string, who: { accessToken: string }, jobId: string, body: object) =>
    t.http.post(`${base(restId)}/jobs/${jobId}/ack`).set('Authorization', bearer(who)).send(body);

  it('1. completing an order queues exactly one job for the restaurant; auto-print off queues none', async () => {
    const { owner, rest } = await setup();
    const o = await mkOrder(rest.id, 1);
    await complete(rest.id, o.id, owner).expect(201);
    const js = await jobs({ orderId: o.id });
    expect(js.map((j) => [j.deviceId, j.kind, j.status])).toEqual([[null, 'ORDER_CHECK', 'PENDING']]);
    const lines = (js[0].payload as { lines: { k: string; a?: string }[] }).lines;
    expect(lines.find((l) => l.k === 'title')?.a).toBe('Print Bistro');
    expect(JSON.stringify(lines)).not.toContain('01099887766'); // no customer phone on the slip

    // a second collect cannot queue again (already collected), and the unique key backs that up
    await complete(rest.id, o.id, owner).expect(409);
    expect((await jobs({ orderId: o.id })).length).toBe(1);

    await t.http.patch(`/api/v1/restaurants/${rest.id}/settings/auto-print`).set('Authorization', bearer(owner)).send({ autoPrint: false }).expect(200);
    const o2 = await mkOrder(rest.id, 2);
    await complete(rest.id, o2.id, owner).expect(201);
    expect((await jobs({ orderId: o2.id })).length).toBe(0);
  });

  it('1b. the queued check carries that restaurant\'s own logo, and none when it has not uploaded one', async () => {
    const { owner, rest } = await setup();
    const other = await registerAndLogin(t.http, 'other@print.com', 'Other');
    const otherRest = await createRestaurant(t.http, other.accessToken, 'Other Bistro');
    await upgradeToPro(t.prisma, otherRest.id);
    const PNG_1PX = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const up = await t.http.post(`/api/v1/restaurants/${rest.id}/uploads?kind=logo`)
      .set('Authorization', bearer(owner)).attach('file', PNG_1PX, 'logo.png').expect(201);
    await t.http.patch(`/api/v1/restaurants/${rest.id}/settings`).set('Authorization', bearer(owner))
      .send({ logoUrl: up.body.url }).expect(200);

    const mine = await mkOrder(rest.id, 1);
    await complete(rest.id, mine.id, owner).expect(201);
    const theirs = await mkOrder(otherRest.id, 1);
    await complete(otherRest.id, theirs.id, other).expect(201);

    const [a] = await jobs({ orderId: mine.id });
    const [b] = await jobs({ orderId: theirs.id });
    expect((a.payload as { logoUrl: string | null }).logoUrl).toBe(up.body.url);
    expect((b.payload as { logoUrl: string | null }).logoUrl).toBeNull();
  });

  it('2. two open pages never get the same check; ACK printed is final', async () => {
    const { owner, rest, cashier } = await setup();
    const o = await mkOrder(rest.id, 1);
    await complete(rest.id, o.id, owner).expect(201);
    const [job] = await jobs({ orderId: o.id });

    const c1 = await claim(rest.id, cashier, 'tab-aaaa1111').expect(201);
    expect(c1.body.id).toBe(job.id);
    expect((c1.body.payload as { lines: unknown[] }).lines.length).toBeGreaterThan(5);
    const c2 = await claim(rest.id, cashier, 'tab-bbbb2222').expect(201);
    expect(c2.body.id).toBeUndefined();
    const claimed = await jobs({ orderId: o.id, status: 'CLAIMED' });
    expect(claimed.length).toBe(1);
    expect(claimed[0].claimedBy).toBe('tab-aaaa1111');

    expect((await ack(rest.id, cashier, job.id, { ok: true }).expect(201)).body.status).toBe('PRINTED');
    expect((await ack(rest.id, cashier, job.id, { ok: true }).expect(201)).body.status).toBe('PRINTED');
    expect((await jobs({ id: job.id }))[0].status).toBe('PRINTED');
    const c3 = await claim(rest.id, cashier, 'tab-cccc3333').expect(201);
    expect(c3.body.id).toBeUndefined();
  });

  it('3. a claim nobody finished comes back after the 60s lease; the queue counts it as waiting', async () => {
    const { owner, rest, cashier } = await setup();
    const o = await mkOrder(rest.id, 1);
    await complete(rest.id, o.id, owner).expect(201);
    const [job] = await jobs({ orderId: o.id });
    await claim(rest.id, cashier, 'tab-aaaa1111').expect(201);
    const q = await t.http.get(`${base(rest.id)}/queue`).set('Authorization', bearer(cashier)).expect(200);
    expect(q.body).toMatchObject({ autoPrint: true, waiting: 1, failed: 0, printedToday: 0 });
    // still leased: another page gets nothing
    expect((await claim(rest.id, cashier, 'tab-bbbb2222').expect(201)).body.id).toBeUndefined();
    // the page died mid-print: the lease expires and the check goes to whoever is open
    await t.prisma.printJob.update({ where: { id: job.id }, data: { claimedAt: new Date(Date.now() - 61_000) } });
    const again = await claim(rest.id, cashier, 'tab-bbbb2222').expect(201);
    expect(again.body.id).toBe(job.id);
    expect((await jobs({ id: job.id }))[0].claimedBy).toBe('tab-bbbb2222');
  });

  it('4. printer offline does not use an attempt; print errors back off and cap at FAILED; retry revives', async () => {
    const { owner, rest, cashier } = await setup();
    const o = await mkOrder(rest.id, 1);
    await complete(rest.id, o.id, owner).expect(201);
    const [job] = await jobs({ orderId: o.id });
    const take = async () => {
      await t.prisma.printJob.update({ where: { id: job.id }, data: { status: 'PENDING', claimedAt: null, claimedBy: null, nextAttemptAt: new Date(Date.now() - 1000) } });
      return claim(rest.id, cashier, 'tab-aaaa1111').expect(201);
    };

    await claim(rest.id, cashier, 'tab-aaaa1111').expect(201);
    expect((await ack(rest.id, cashier, job.id, { ok: false, offline: true, error: 'printer offline' }).expect(201)).body.status).toBe('PENDING');
    let row = (await jobs({ id: job.id }))[0];
    expect([row.attempts, row.lastError]).toEqual([0, 'printer offline']);
    expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect((await claim(rest.id, cashier, 'tab-bbbb2222').expect(201)).body.id).toBeUndefined(); // not due for 30s

    for (let i = 1; i <= 5; i++) {
      await take();
      expect((await ack(rest.id, cashier, job.id, { ok: false, error: 'paper out' }).expect(201)).body.status).toBe('PENDING');
      row = (await jobs({ id: job.id }))[0];
      expect(row.attempts).toBe(i);
      expect(row.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    }
    await take();
    expect((await ack(rest.id, cashier, job.id, { ok: false, error: 'paper out' }).expect(201)).body.status).toBe('FAILED');

    const q = await t.http.get(`${base(rest.id)}/queue`).set('Authorization', bearer(cashier)).expect(200);
    expect(q.body).toMatchObject({ waiting: 0, failed: 1 });
    const failedList = await t.http.get(`${base(rest.id)}/jobs/failed`).set('Authorization', bearer(cashier)).expect(200);
    expect(failedList.body[0]).toMatchObject({ id: job.id, orderNumber: 1, lastError: 'paper out' });

    await t.http.post(`${base(rest.id)}/jobs/${job.id}/retry`).set('Authorization', bearer(cashier)).expect(201);
    await claim(rest.id, cashier, 'tab-aaaa1111').expect(201);
    await ack(rest.id, cashier, job.id, { ok: true }).expect(201);
    expect((await jobs({ id: job.id }))[0].status).toBe('PRINTED');
  });

  it('5. the queue is per restaurant and needs a cashier', async () => {
    const { owner, rest, manager } = await setup();
    const kitchen = await addStaff(t, rest.id, 'KITCHEN', 'k@print.com');
    const owner2 = await registerAndLogin(t.http, 'o2@print.com', 'O2');
    const rest2 = await createRestaurant(t.http, owner2.accessToken, 'Other');
    await upgradeToPro(t.prisma, rest2.id);
    const cashier2 = await addStaff(t, rest2.id, 'CASHIER', 'cash2@print.com');
    const o = await mkOrder(rest.id, 1);
    await complete(rest.id, o.id, owner).expect(201);
    const [job] = await jobs({ orderId: o.id });

    // another restaurant's cashier cannot even reach this queue, and the job never leaves PENDING
    await claim(rest.id, cashier2, 'tab-other0001').expect(404);
    await ack(rest.id, cashier2, job.id, { ok: true }).expect(404);
    await t.http.post(`${base(rest.id)}/jobs/claim`).set('Authorization', bearer(kitchen)).send({ tabId: 'tab-kitchen01' }).expect(403);
    await t.http.post(`${base(rest.id)}/jobs/claim`).send({ tabId: 'tab-anon00001' }).expect(401);
    expect((await jobs({ id: job.id }))[0].status).toBe('PENDING');
    // the manager can still read the queue
    await t.http.get(`${base(rest.id)}/queue`).set('Authorization', bearer(manager)).expect(200);
  });

  it('6. the old print agent stays inert: a paired device gets nothing to print', async () => {
    const { owner, rest, manager } = await setup();
    const p = await t.http.post(`${base(rest.id)}/pairings`).set('Authorization', bearer(manager)).expect(201);
    const dev = await t.http.post('/api/v1/print-agent/pair').send({ code: p.body.code, name: 'Till 1' }).expect(201);
    const o = await mkOrder(rest.id, 1);
    await complete(rest.id, o.id, owner).expect(201);
    const [job] = await jobs({ orderId: o.id });
    expect(job.deviceId).toBeNull();
    const due = await t.http.get('/api/v1/print-agent/jobs/due').set({ Authorization: `Bearer ${dev.body.deviceToken}` }).expect(200);
    expect(due.body.jobIds).toEqual([]);
    await t.http.post(`/api/v1/print-agent/jobs/${job.id}/claim`).set({ Authorization: `Bearer ${dev.body.deviceToken}` }).expect(404);
  });
});
