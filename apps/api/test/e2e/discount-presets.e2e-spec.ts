import { TestApp, addStaff, cleanAll, createRestaurant, createTestApp, registerAndLogin, upgradeToPro } from './app.helper';

/**
 * The shop's own discounts: the manager and the owner define them once, the till
 * offers them as choices, and every order keeps the name it was given under. The
 * record of what was given is the discounts page, and its total is the money the
 * shift close already reports.
 */
describe('Discount presets (e2e)', () => {
  let t: TestApp;
  beforeAll(async () => { t = await createTestApp(); await t.app.listen(0); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => { await cleanAll(t); });
  const bearer = (u: { accessToken: string }) => `Bearer ${u.accessToken}`;

  async function setup() {
    const owner = await registerAndLogin(t.http, 'owner@shop.com', 'Owner');
    const rest = await createRestaurant(t.http, owner.accessToken, 'Preset Bistro');
    await upgradeToPro(t.prisma, rest.id);
    const cashier = await addStaff(t, rest.id, 'CASHIER', 'cash@shop.com');
    const manager = await addStaff(t, rest.id, 'MANAGER', 'mgr@shop.com');
    const setPin = (userId: string, pin: string) =>
      t.http.patch(`/api/v1/restaurants/${rest.id}/staff/members/${userId}/pin`)
        .set('Authorization', bearer(owner)).send({ pin }).expect(200);
    await setPin(cashier.userId, '1234');
    await t.http.put(`/api/v1/restaurants/${rest.id}/order-edit-password`)
      .set('Authorization', bearer(manager)).send({ password: 'shifts-2026' }).expect(200);
    const menu = await t.prisma.menu.create({ data: { restaurantId: rest.id, name: 'Main', status: 'PUBLISHED' } as never });
    const cat = await t.prisma.category.create({ data: { restaurantId: rest.id, menuId: menu.id, name: 'Mains', isActive: true } as never });
    const kebab = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Kebab', basePrice: 50, isAvailable: true } as never,
    });
    const tea = await t.prisma.product.create({
      data: { restaurantId: rest.id, categoryId: cat.id, name: 'Tea', basePrice: 15, isAvailable: true } as never,
    });
    return { owner, rest, cashier, manager, kebab, tea };
  }

  const presets = (restId: string) => `/api/v1/restaurants/${restId}/discount-presets`;
  const preset = (restId: string, who: { accessToken: string }, body: Record<string, unknown>) =>
    t.http.post(presets(restId)).set('Authorization', bearer(who)).send(body);
  const discount = (restId: string, orderId: string, who: { accessToken: string }, body: Record<string, unknown>) =>
    t.http.post(`/api/v1/restaurants/${restId}/orders/${orderId}/discount`).set('Authorization', bearer(who)).send(body);

  async function counterOrder(restId: string, who: { accessToken: string }, ids: { kebab: string; tea: string }) {
    const created = await t.http.post(`/api/v1/restaurants/${restId}/orders`).set('Authorization', bearer(who)).send({
      deviceId: 'till-a', type: 'PICKUP', customerName: 'Walk in', customerPhone: '01099887766',
      items: [{ productId: ids.kebab, quantity: 3 }, { productId: ids.tea, quantity: 2 }],
    }).expect(201);
    return created.body as { id: string; subtotal: string; total: string };
  }

  it('1. the till reads the active presets; the manager and the owner write them, the cashier cannot', async () => {
    const { rest, owner, cashier, manager } = await setup();

    // the cashier cannot create or edit
    expect((await preset(rest.id, cashier, { name: 'خصم موظف', kind: 'PERCENT', value: 10 })).status).toBe(403);

    const made = await preset(rest.id, manager, { name: 'خصم ٢٥٪', kind: 'PERCENT', value: 25 }).expect(201);
    expect(Number(made.body.value)).toBe(25);
    const byOwner = await preset(rest.id, owner, { name: 'خصم ١٠ جنيه', kind: 'AMOUNT', value: 10 }).expect(201);

    // the till's list is both, active only
    const seen = await t.http.get(presets(rest.id)).set('Authorization', bearer(cashier)).expect(200);
    expect(seen.body.map((p: { name: string }) => p.name).sort()).toEqual(['خصم ١٠ جنيه', 'خصم ٢٥٪'].sort());

    // renaming and deactivating is the manager's
    const renamed = await t.http.patch(`${presets(rest.id)}/${made.body.id}`)
      .set('Authorization', bearer(manager)).send({ name: 'خصم الموظفين', isActive: false }).expect(200);
    expect(renamed.body.name).toBe('خصم الموظفين');
    expect(renamed.body.isActive).toBe(false);
    expect((await t.http.patch(`${presets(rest.id)}/${byOwner.body.id}`).set('Authorization', bearer(cashier)).send({ name: 'x y' })).status).toBe(403);

    // a deactivated preset is gone from the till but still in the manager's list
    const tillList = await t.http.get(presets(rest.id)).set('Authorization', bearer(cashier)).expect(200);
    expect(tillList.body.map((p: { id: string }) => p.id)).toEqual([byOwner.body.id]);
    const allList = await t.http.get(`${presets(rest.id)}?all=1`).set('Authorization', bearer(manager)).expect(200);
    expect(allList.body).toHaveLength(2);

    // the same validation as a manual discount
    expect((await preset(rest.id, manager, { name: 'غلط', kind: 'PERCENT', value: 101 })).body.code).toBe('ORDER_DISCOUNT_INVALID');
    expect((await preset(rest.id, manager, { name: 'غلط', kind: 'AMOUNT', value: 0 })).body.code).toBe('ORDER_DISCOUNT_INVALID');
  });

  it('2. applying a preset is real money, prints on the receipt, and lands in the discounts page and the close', async () => {
    const { rest, owner, cashier, manager, kebab, tea } = await setup();
    const shift = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const p = await preset(rest.id, manager, { name: 'خصم ٢٥٪', kind: 'PERCENT', value: 25 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });

    // the password is still the gate, presets or not
    expect((await discount(rest.id, order.id, cashier, { presetId: p.body.id })).body.code).toBe('EDIT_PASSWORD_REQUIRED');
    const applied = await discount(rest.id, order.id, cashier, { presetId: p.body.id, editPassword: 'shifts-2026' }).expect(201);
    expect(Number(applied.body.total)).toBe(135);
    expect(Number(applied.body.discountAmount)).toBe(45);
    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.discountPresetId).toBe(p.body.id);
    expect(row.discountPresetName).toBe('خصم ٢٥٪');
    expect(row.discountKind).toBe('PERCENT');
    expect(Number(row.discountValue)).toBe(25);

    // an inactive preset cannot be applied
    await t.http.patch(`${presets(rest.id)}/${p.body.id}`).set('Authorization', bearer(manager)).send({ isActive: false }).expect(200);
    const other = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    expect((await discount(rest.id, other.id, cashier, { presetId: p.body.id, editPassword: 'shifts-2026' })).body.code).toBe('DISCOUNT_PRESET_INACTIVE');
    await t.http.patch(`${presets(rest.id)}/${p.body.id}`).set('Authorization', bearer(manager)).send({ isActive: true }).expect(200);

    // a preset that would push the total below zero is refused at apply time, same as a manual one
    const huge = await preset(rest.id, manager, { name: 'خصم كبير', kind: 'AMOUNT', value: 1000 }).expect(201);
    expect((await discount(rest.id, other.id, cashier, { presetId: huge.body.id, editPassword: 'shifts-2026' })).body.code).toBe('ORDER_DISCOUNT_TOO_LARGE');

    // the extra order was only there to prove the inactive preset is refused
    await t.http.patch(`/api/v1/restaurants/${rest.id}/orders/${other.id}/status`)
      .set('Authorization', bearer(owner)).send({ status: 'CANCELLED' }).expect(200);

    // the money, the receipt the printer gets, and the close
    await t.http.post(`/api/v1/restaurants/${rest.id}/orders/${order.id}/collect`)
      .set('Authorization', bearer(cashier)).send({ collectedMethod: 'CASH', deviceId: 'till-a' }).expect(201);
    const job = await t.prisma.printJob.findFirstOrThrow({ where: { orderId: order.id, kind: 'ORDER_CHECK' } });
    const lines = (job.payload as { lines: { k: string; a?: string; b?: string }[] }).lines;
    expect(lines).toContainEqual({ k: 'row', a: 'خصم', b: '-45 ج.م' });
    expect(lines).toContainEqual({ k: 'row', a: 'الإجمالي', b: '135 ج.م', bold: true });

    const closed = await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/${shift.body.id}/close`)
      .set('Authorization', bearer(manager)).send({ countedCash: 135 }).expect(201);
    const [income, items, drawer] = closed.body.reports;
    expect(income.collected).toBe(135);
    expect(items.grandTotal).toBe(135);
    expect(items.discounts).toBe(45);
    expect(drawer.expected).toBe(135);
    expect(drawer.difference).toBe(0);

    // the discounts page agrees with the close, and the cashier cannot open it
    const report = await t.http.get(`/api/v1/restaurants/${rest.id}/discounts`).set('Authorization', bearer(manager)).expect(200);
    expect(report.body.count).toBe(1);
    expect(report.body.totalDiscount).toBe(45);
    expect(report.body.totalDiscount).toBe(items.discounts);
    expect(report.body.rows[0]).toMatchObject({
      orderId: order.id,
      presetName: 'خصم ٢٥٪', manual: false, kind: 'PERCENT', value: 25, amount: 45, collected: true,
    });
    expect(report.body.rows[0].appliedBy).toBeTruthy();
    expect((await t.http.get(`/api/v1/restaurants/${rest.id}/discounts`).set('Authorization', bearer(cashier))).status).toBe(403);
  });

  it('3. renaming a preset never rewrites an order that was already discounted with it', async () => {
    const { rest, owner, cashier, manager, kebab, tea } = await setup();
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const p = await preset(rest.id, manager, { name: 'خصم الافتتاح', kind: 'AMOUNT', value: 20 }).expect(201);
    const order = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    await discount(rest.id, order.id, cashier, { presetId: p.body.id, editPassword: 'shifts-2026' }).expect(201);

    await t.http.patch(`${presets(rest.id)}/${p.body.id}`).set('Authorization', bearer(manager))
      .send({ name: 'خصم الشتاء', value: 30 }).expect(200);

    const row = await t.prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.discountPresetName).toBe('خصم الافتتاح');
    expect(Number(row.discountValue)).toBe(20);
    expect(Number(row.total)).toBe(160);

    const report = await t.http.get(`/api/v1/restaurants/${rest.id}/discounts`).set('Authorization', bearer(owner)).expect(200);
    expect(report.body.rows[0].presetName).toBe('خصم الافتتاح');
    expect(report.body.rows[0].amount).toBe(20);
  });

  it('4. the discounts page filters by day, totals the range, and keeps manual and preset apart', async () => {
    const { rest, owner, cashier, manager, kebab, tea } = await setup();
    await t.http.post(`/api/v1/restaurants/${rest.id}/shifts/open`).set('Authorization', bearer(cashier))
      .send({ name: 'Ali', phone: '01000000000', deviceId: 'till-a', pin: '1234', openingCash: 0 }).expect(201);
    const p = await preset(rest.id, manager, { name: 'خصم ١٠٪', kind: 'PERCENT', value: 10 }).expect(201);

    const first = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    await discount(rest.id, first.id, cashier, { presetId: p.body.id, editPassword: 'shifts-2026' }).expect(201);
    const second = await counterOrder(rest.id, cashier, { kebab: kebab.id, tea: tea.id });
    await discount(rest.id, second.id, cashier, { kind: 'AMOUNT', value: 30, reason: 'صديق', editPassword: 'shifts-2026' }).expect(201);

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
    const report = await t.http.get(`/api/v1/restaurants/${rest.id}/discounts?from=${today}&to=${today}`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(report.body.count).toBe(2);
    expect(report.body.totalDiscount).toBe(48); // 18 from the preset, 30 manual
    const presetRow = report.body.rows.find((r: { manual: boolean }) => !r.manual);
    const manualRow = report.body.rows.find((r: { manual: boolean }) => r.manual);
    expect(presetRow.presetName).toBe('خصم ١٠٪');
    expect(manualRow.presetName).toBeNull();
    expect(manualRow.reason).toBe('صديق');
    expect(report.body.byDay).toEqual([{ date: today, count: 2, amount: 48 }]);

    // a day with nothing in it is empty, not everything
    const empty = await t.http.get(`/api/v1/restaurants/${rest.id}/discounts?from=2020-01-01&to=2020-01-01`)
      .set('Authorization', bearer(owner)).expect(200);
    expect(empty.body.count).toBe(0);
    expect(empty.body.totalDiscount).toBe(0);
  });
});
