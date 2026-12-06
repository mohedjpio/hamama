import { Injectable, Logger } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { Prisma, ShiftStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { errors } from '../common/errors';
import { owesNothingWhere } from '../orders/table-settlement';
import { CloseShiftDto, OpenShiftDto } from './dto/shifts.dto';
import { DEFAULT_CURRENCY } from '../common/currency';

const round2 = (n: number) => Math.round(n * 100) / 100;
const digits = (v: string) => v.replace(/[^0-9]/g, '');

export type CollectedMethodName = 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE';

export interface ShiftMoney {
  /** Money the shift took in, by how it came in. */
  byMethod: { method: CollectedMethodName; count: number; amount: number }[];
  collected: number;
  orders: number;
  /** Every channel that took money, DINE_IN included, so the rows add up to `collected`. */
  byType: { type: OrderChannel; count: number; amount: number }[];
  /** Delivery / table / counter split. Manager and owner only: stripped for a cashier. */
  channels?: { channel: OrderChannel; count: number; amount: number; share: number }[];
  /** countedCash - openingCash - cash collected, when the cash was counted. */
  cashDifference: number | null;
  /** Orders of this shift still not delivered: they block the close. */
  undelivered: number;
}

type OrderChannel = 'DELIVERY' | 'PICKUP' | 'DINE_IN';

/** One print job: the shift income report. */
export interface IncomeReport {
  kind: 'income';
  shiftId: string;
  cashierName: string | null;
  openedAt: Date;
  closedAt: Date | null;
  byMethod: ShiftMoney['byMethod'];
  byType: ShiftMoney['byType'];
  /** Delivery / table / counter split. Manager and owner only. */
  channels?: ShiftMoney['channels'];
  collected: number;
  orders: number;
  currency: string;
}

/** One print job: the item report for the shift. */
export interface ItemsReport {
  kind: 'items';
  shiftId: string;
  cashierName: string | null;
  openedAt: Date;
  closedAt: Date | null;
  rows: { name: string; variantName: string | null; quantity: number; amount: number }[];
  deliveryFees: number;
  itemsTotal: number;
  /** Money given off at the till, so the grand total is what was actually collected. */
  discounts: number;
  grandTotal: number;
  orderCount: number;
  currency: string;
}

/** One print job: the drawer difference. */
export interface DrawerReport {
  kind: 'drawer';
  shiftId: string;
  cashierName: string | null;
  openedAt: Date;
  closedAt: Date | null;
  openingCash: number;
  cashCollected: number;
  expected: number;
  countedCash: number | null;
  difference: number | null;
  currency: string;
}

export type ShiftReport = IncomeReport | ItemsReport | DrawerReport;

/**
 * Cashier shifts. A shift belongs to one cashier on one till (device), is
 * opened with his personal code, and stays open across browsers until he closes
 * it: nothing here closes a shift on a timeout.
 *
 * Which orders are "its" orders: a counter order keyed in while the shift is
 * open on that till carries the shift's id. Money that the cashier collected
 * inside the shift window but on an order that was not keyed in under it (a
 * delivery order placed online, collected on the phone) still counts for the
 * drawer, so the income and drawer reports add those in.
 */
/**
 * Orders that still hold a shift open. A table order never does: a shift ends
 * while a party is still sitting, and no cashier can be made to stay open until
 * the last guest leaves. Table debt is tracked on the floor instead - the table
 * stays occupied and owing until its money is collected, and any open till can
 * collect it afterwards. Counter and delivery orders are unchanged: a pickup
 * order completes when it is collected, and a delivery order is still out with
 * the courier.
 */
const undeliveredWhere = (restaurantId: string, shiftId: string): Prisma.OrderWhereInput => ({
  restaurantId,
  shiftId,
  status: { notIn: ['COMPLETED', 'CANCELLED'] },
  NOT: { type: 'DINE_IN' },
});

@Injectable()
export class ShiftsService {
  private readonly logger = new Logger('ShiftsService');

  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
  ) {}

  private view(s: {
    id: string; userId: string; deviceId: string; status: ShiftStatus; openedAt: Date; closedAt: Date | null;
    currency?: string | null;
    timezoneOffsetMinutes?: number | null;
    openingCash: unknown; countedCash: unknown; closedByUserId: string | null; closeNote: string | null;
    user?: { id: string; name: string; email: string } | null;
  }) {
    return {
      id: s.id,
      userId: s.userId,
      deviceId: s.deviceId,
      cashierName: s.user?.name ?? null,
      cashierEmail: s.user?.email ?? null,
      status: s.status,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      // The currency this shift traded in, and the offset its day was cut at,
      // both snapshotted at open.
      currency: s.currency ?? null,
      timezoneOffsetMinutes: s.timezoneOffsetMinutes ?? null,
      // The local date the shift opened on, at the offset it opened under. A
      // closed shift keeps its day even after the owner moves the restaurant.
      day: new Date(s.openedAt.getTime() + (s.timezoneOffsetMinutes ?? 120) * 60_000).toISOString().slice(0, 10),
      openingCash: Number(s.openingCash ?? 0),
      countedCash: s.countedCash === null || s.countedCash === undefined ? null : Number(s.countedCash),
      closedByUserId: s.closedByUserId,
      closeNote: s.closeNote,
    };
  }

  /**
   * The shift open on this till, or (when the caller is a cashier) his own open
   * shift on another till. A closed browser loses nothing: the row is the state.
   */
  async current(restaurantId: string, userId: string, deviceId?: string) {
    const select = { user: { select: { id: true, name: true, email: true } } } as const;
    if (deviceId) {
      const onDevice = await this.prisma.client.shift.findFirst({
        where: { restaurantId, deviceId, status: 'OPEN' }, include: select,
      });
      // `mine` is decided here, so the till never has to guess whose shift it is.
      if (onDevice) return { ...this.view(onDevice), mine: onDevice.userId === userId };
    }
    const own = await this.prisma.client.shift.findFirst({
      where: { restaurantId, userId, status: 'OPEN' }, include: select,
    });
    return own ? { ...this.view(own), mine: true } : null;
  }

  /** Who is open right now, on which till. Manager and up. */
  async openShifts(restaurantId: string) {
    const rows = await this.prisma.client.shift.findMany({
      where: { restaurantId, status: 'OPEN' },
      orderBy: { openedAt: 'asc' },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!rows.length) return [];
    // One query for the orders of every listed shift. Each shift's own query is
    // the same shape, so the rows are assigned here exactly as they were matched
    // there: by shiftId, or by the collector and his window when the order
    // carries no shift.
    const orders = await this.prisma.client.order.findMany({
      where: {
        restaurantId,
        OR: [
          { shiftId: { in: rows.map((s) => s.id) } },
          { shiftId: null, collectedAt: { not: null } },
        ],
      },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });
    const byShift = new Map<string, typeof orders>();
    for (const o of orders) {
      const owners: string[] = [];
      if (o.shiftId) owners.push(o.shiftId);
      else {
        for (const s of rows) {
          const to = s.closedAt ?? new Date();
          if (o.collectedByUserId === s.userId && o.collectedAt && o.collectedAt >= s.openedAt && o.collectedAt < to) owners.push(s.id);
        }
      }
      for (const id of owners) {
        const arr = byShift.get(id) ?? [];
        arr.push(o);
        byShift.set(id, arr);
      }
    }
    return rows.map((s) => {
      const money = this.summarize(byShift.get(s.id) ?? []);
      return { ...this.view(s), money: { ...money, cashDifference: this.cashDiff(s, money) } };
    });
  }

  async open(restaurantId: string, userId: string, dto: OpenShiftDto) {
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId } },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!member) throw errors.forbiddenRole();
    if (!member.pinHash) throw errors.shiftPinNotSet();
    const ok = await bcrypt.compare(dto.pin, member.pinHash);
    if (!ok) throw errors.shiftPinInvalid();
    // The code is the gate; the typed identity must still be the account holder.
    if (member.phone && digits(member.phone) && digits(dto.phone) !== digits(member.phone)) {
      throw errors.shiftPhoneMismatch();
    }

    const onDevice = await this.prisma.client.shift.findFirst({
      where: { restaurantId, deviceId: dto.deviceId, status: 'OPEN' },
      include: { user: { select: { name: true } } },
    });
    if (onDevice) throw errors.shiftAlreadyOpen(onDevice.user?.name ?? undefined);

    try {
      // The shift snapshots the currency it opens under: the owner may change the
      // restaurant's currency later, and this shift's reports must not move.
      const currency = await this.currencyOf(restaurantId);
      // The offset is snapshotted with the currency, for the same reason: the
      // owner may move the restaurant's clock later, and a closed shift's day
      // boundaries must not move with it.
      const offsetRow = await this.prisma.client.restaurant.findUnique({
        where: { id: restaurantId }, select: { timezoneOffsetMinutes: true },
      });
      const shift = await this.prisma.client.shift.create({
        data: {
          restaurantId,
          userId,
          deviceId: dto.deviceId,
          status: 'OPEN',
          currency,
          timezoneOffsetMinutes: offsetRow?.timezoneOffsetMinutes ?? 120,
          openingCash: dto.openingCash ?? 0,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      });
      // The queue that formed while the till was shut joins this shift, once.
      // Externally-created orders that never got a shift (nobody was open to
      // own them) are adopted here, and only those created since the last shift
      // closed, so an old order is never dragged into a new day's figures.
      const lastClosed = await this.prisma.client.shift.findFirst({
        where: { restaurantId, status: 'CLOSED' },
        orderBy: { closedAt: 'desc' },
        select: { closedAt: true },
      });
      await this.prisma.client.order.updateMany({
        where: {
          restaurantId,
          shiftId: null,
          OR: [
            {
              createdByUserId: null,
              ...(lastClosed?.closedAt ? { createdAt: { gt: lastClosed.closedAt } } : {}),
            },
            // Table debt carries over by design: it belongs to whichever till is
            // open now, however old the order is, because the party is in the room
            // and the money is still owed. Counter and delivery keep the old rule,
            // so an old order is never dragged into a new day's figures.
            { type: 'DINE_IN', status: { not: 'CANCELLED' }, NOT: owesNothingWhere },
          ],
        },
        data: { shiftId: shift.id },
      });
      return this.view(shift);
    } catch (e) {
      // The partial unique index on (restaurantId, deviceId) is the real guard:
      // two tabs racing on one till both get refused here.
      this.logger.warn(`Shift open refused by the database: ${(e as Error).message}`);
      throw errors.shiftAlreadyOpen();
    }
  }

  /**
   * Closes a shift. Only the cashier who opened it, or a manager and up.
   * Refused while any order of the shift is still undelivered, and the three
   * reports come back with the close so each can go out as its own print job.
   */
  async close(restaurantId: string, shiftId: string, userId: string, role: string, dto: CloseShiftDto) {
    const shift = await this.prisma.client.shift.findFirst({
      where: { id: shiftId, restaurantId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!shift) throw errors.shiftNotFound();
    if (shift.status === 'CLOSED') throw errors.shiftNotOpen();
    const manager = role === 'OWNER' || role === 'MANAGER';
    if (!manager && shift.userId !== userId) throw errors.shiftNotYours();

    // The count and the close are one step: the shift row is locked first, so a
    // counter order either lands before the count (and blocks the close) or waits
    // for the lock and finds the till closed. Nothing can slip between them.
    const result = await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const rows = await tx.$queryRaw<{ status: string; version: number }[]>`
        SELECT status, version FROM "Shift" WHERE id = ${shift.id}::uuid FOR UPDATE`;
      if (!rows.length || rows[0].status !== 'OPEN') throw errors.shiftNotOpen();
      const undelivered = await tx.order.count({ where: undeliveredWhere(restaurantId, shift.id) });
      if (undelivered > 0) throw errors.shiftHasUndelivered(undelivered);
      const claimed = await tx.shift.updateMany({
        where: { id: shift.id, status: 'OPEN', version: rows[0].version },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          countedCash: dto.countedCash ?? null,
          closedByUserId: userId,
          closeNote: dto.note ?? null,
          version: { increment: 1 },
        },
      });
      // Two closes at the same moment: the loser is told, and its counted cash
      // and reports never land.
      if (claimed.count !== 1) throw errors.shiftNotOpen();
      const closed = await tx.shift.findUniqueOrThrow({
        where: { id: shift.id },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      // The reports are built here, once, and returned with the close: the till
      // sends them to the printer as three separate jobs. They are built inside
      // the close, BEFORE the carry-over below, so the closed shift keeps exactly
      // the orders and the money it was paid for.
      const reports = await this.reports(restaurantId, closed.id, role, tx);
      // The floor moves with the party. A table order that nobody has paid for yet
      // waits for the next till instead of being stranded on a shift nobody can
      // open again. Collected orders never move, and nothing is ever deleted.
      //
      // This is in the same transaction as the close on purpose: if the carry
      // fails, the shift does not close either. A close that committed and then
      // lost its carry would leave a shut till holding unpaid table orders that
      // never reach the next one, which is a half-state nobody can fix from the
      // till at eleven at night.
      const carried = await tx.order.updateMany({
        where: this.carryWhere(restaurantId, closed.id),
        data: { shiftId: null },
      });
      return { closed, reports, carried };
    });
    return {
      ...this.view(result.closed),
      reports: result.reports,
      carried: { orders: result.carried.count },
    };
  }

  /** The one rule for what a close carries: this shift's table orders nobody paid for. */
  private carryWhere(restaurantId: string, shiftId: string): Prisma.OrderWhereInput {
    return {
      restaurantId,
      shiftId,
      type: 'DINE_IN',
      status: { not: 'CANCELLED' },
      NOT: owesNothingWhere,
    };
  }

  /**
   * What closing this shift would carry over, table by table. The close screen
   * shows it and asks before the till goes dark; the numbers here are read with
   * the same rule the close uses, so the warning and the outcome agree.
   */
  async carryPreview(restaurantId: string, shiftId: string, userId: string, role: string) {
    const shift = await this.prisma.client.shift.findFirst({
      where: { id: shiftId, restaurantId },
      select: { id: true, userId: true },
    });
    if (!shift) throw errors.shiftNotFound();
    const manager = role === 'OWNER' || role === 'MANAGER';
    if (!manager && shift.userId !== userId) throw errors.shiftNotYours();

    const orders = await this.prisma.client.order.findMany({
      where: this.carryWhere(restaurantId, shiftId),
      select: { tableId: true, tableLabel: true, total: true },
      orderBy: { createdAt: 'asc' },
    });
    const byTable = new Map<string, { tableId: string | null; name: string; orders: number; total: number }>();
    for (const o of orders) {
      const key = o.tableId ?? '';
      const row = byTable.get(key) ?? { tableId: o.tableId, name: o.tableLabel ?? '', orders: 0, total: 0 };
      row.orders += 1;
      row.total = Math.round((row.total + Number(o.total)) * 100) / 100;
      byTable.set(key, row);
    }
    return {
      orders: orders.length,
      total: Math.round(orders.reduce((n, o) => n + Number(o.total), 0) * 100) / 100,
      tables: [...byTable.values()],
    };
  }

  /** Orders of this shift that are still not delivered. Cancelled ones do not count. */
  private async undeliveredCount(restaurantId: string, shiftId: string) {
    return this.prisma.client.order.count({ where: undeliveredWhere(restaurantId, shiftId) });
  }

  /**
   * The orders a shift answers for: the ones keyed in under it, plus orders it
   * collected money on inside its window (an online delivery order paid at the door).
   */
  private async ordersOf(
    restaurantId: string,
    shift: { id: string; userId: string; openedAt: Date; closedAt: Date | null },
    db?: Prisma.TransactionClient,
  ) {
    const client = db ?? this.prisma.client;
    const to = shift.closedAt ?? new Date();
    return client.order.findMany({
      where: {
        restaurantId,
        OR: [
          { shiftId: shift.id },
          { shiftId: null, collectedByUserId: shift.userId, collectedAt: { gte: shift.openedAt, lt: to } },
        ],
      },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * The restaurant's own currency, read once per report. Every money figure a
   * shift hands back is in it: the income, the items and the drawer.
   */
  private async currencyOf(restaurantId: string, db?: Prisma.TransactionClient): Promise<string> {
    const client = db ?? this.prisma.client;
    const row = await client.restaurant.findUnique({ where: { id: restaurantId }, select: { currency: true } });
    return row?.currency ?? DEFAULT_CURRENCY;
  }

  /** Money that belongs to a shift: what it took in, split by method and by order type. */
  async money(
    restaurantId: string,
    shift: { id: string; userId: string; openedAt: Date; closedAt: Date | null },
    db?: Prisma.TransactionClient,
  ): Promise<ShiftMoney> {
    return this.summarize(await this.ordersOf(restaurantId, shift, db));
  }

  /** The money of one shift, from orders already loaded. Pure: no queries. */
  private summarize(orders: Awaited<ReturnType<ShiftsService['ordersOf']>>): ShiftMoney {
    const counted = orders.filter((o) => o.status !== 'CANCELLED');

    const merged = new Map<CollectedMethodName, { count: number; amount: number }>();
    const bump = (m: CollectedMethodName, amount: number) => {
      const cur = merged.get(m) ?? { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += amount;
      merged.set(m, cur);
    };
    for (const o of counted) {
      const amount = Number(o.total);
      if (o.paymentMethod === 'ONLINE') {
        if (o.paymentStatus === 'PAID') bump('ONLINE', amount);
        continue;
      }
      if (o.collectedMethod) bump(o.collectedMethod as CollectedMethodName, amount);
    }

    const byMethod = [...merged.entries()]
      .map(([method, v]) => ({ method, count: v.count, amount: round2(v.amount) }))
      .sort((a, b) => b.amount - a.amount);

    // Every channel that took money, so the type rows reconcile with `collected`.
    const typeTotal = (t: OrderChannel) => {
      const rows = counted.filter((o) => o.type === t && (o.paymentMethod === 'ONLINE' ? o.paymentStatus === 'PAID' : !!o.collectedMethod));
      return { type: t, count: rows.length, amount: round2(rows.reduce((n, o) => n + Number(o.total), 0)) };
    };
    const byType = [typeTotal('DELIVERY'), typeTotal('PICKUP'), typeTotal('DINE_IN')];
    const collectedTotal = round2(byMethod.reduce((n, m) => n + m.amount, 0));
    const channels = byType.map((t) => ({
      channel: t.type,
      count: t.count,
      amount: t.amount,
      // Share of the money that came in, not of the orders: a channel is judged by what it brought.
      share: collectedTotal > 0 ? round2((t.amount / collectedTotal) * 100) : 0,
    }));

    return {
      byMethod,
      byType,
      channels,
      collected: collectedTotal,
      orders: counted.filter((o) => (o.paymentMethod === 'ONLINE' ? o.paymentStatus === 'PAID' : !!o.collectedMethod)).length,
      cashDifference: null,
      undelivered: counted.filter((o) => o.status !== 'COMPLETED').length,
    };
  }

  /** The three reports of a shift, in print order: income, items, drawer. */
  async reports(
    restaurantId: string,
    shiftId: string,
    role?: string,
    db?: Prisma.TransactionClient,
  ): Promise<ShiftReport[]> {
    const client = db ?? this.prisma.client;
    const manager = role === undefined || role === 'OWNER' || role === 'MANAGER';
    const shift = await client.shift.findFirst({
      where: { id: shiftId, restaurantId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!shift) throw errors.shiftNotFound();
    const orders = await this.ordersOf(restaurantId, shift, db);
    const counted = orders.filter((o) => o.status !== 'CANCELLED');
    const money = await this.money(restaurantId, shift, db);
    // The shift's own currency, snapshotted when it opened. Old shifts have none
    // and fall back to the restaurant's, which is the value they ran under.
    const currency = shift.currency ?? await this.currencyOf(restaurantId, db);
    const base = {
      shiftId: shift.id,
      cashierName: shift.user?.name ?? null,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
    };

    const income: IncomeReport = {
      kind: 'income', ...base,
      byMethod: money.byMethod, byType: money.byType,
      ...(manager ? { channels: money.channels } : {}),
      collected: money.collected, orders: money.orders, currency,
    };

    const itemMap = new Map<string, { name: string; variantName: string | null; quantity: number; amount: number }>();
    for (const o of counted) {
      for (const it of o.items) {
        const key = `${it.productName}__${it.variantName ?? ''}`;
        const cur = itemMap.get(key) ?? { name: it.productName, variantName: it.variantName, quantity: 0, amount: 0 };
        cur.quantity += it.quantity;
        cur.amount += Number(it.lineTotal);
        itemMap.set(key, cur);
      }
    }
    const rows = [...itemMap.values()]
      .map((r) => ({ ...r, amount: round2(r.amount) }))
      .sort((a, b) => b.amount - a.amount);
    const itemsTotal = round2(rows.reduce((n, r) => n + r.amount, 0));
    const deliveryFees = round2(counted.reduce((n, o) => n + Number(o.deliveryFee), 0));
    const discounts = round2(counted.reduce((n, o) => n + Number(o.discountAmount ?? 0), 0));
    const items: ItemsReport = {
      kind: 'items', ...base, rows, deliveryFees, itemsTotal, discounts,
      // The items are listed at menu price; the grand total is what the shop took,
      // so a discount given at the till comes off here and nowhere else.
      grandTotal: round2(itemsTotal + deliveryFees - discounts), orderCount: counted.length, currency,
    };

    const cash = money.byMethod.find((m) => m.method === 'CASH')?.amount ?? 0;
    const openingCash = Number(shift.openingCash ?? 0);
    const countedCash = shift.countedCash === null || shift.countedCash === undefined ? null : Number(shift.countedCash);
    const drawer: DrawerReport = {
      kind: 'drawer', ...base,
      openingCash: round2(openingCash),
      cashCollected: round2(cash),
      expected: round2(openingCash + cash),
      countedCash: countedCash === null ? null : round2(countedCash),
      difference: countedCash === null ? null : round2(countedCash - openingCash - cash),
      currency,
    };

    return [income, items, drawer];
  }

  /** Shift log: newest first. Manager and up. */
  async list(restaurantId: string, limit = 50) {
    const rows = await this.prisma.client.shift.findMany({
      where: { restaurantId },
      orderBy: { openedAt: 'desc' },
      take: limit,
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    const out = [];
    for (const s of rows) {
      const money = await this.money(restaurantId, s);
      out.push({ ...this.view(s), money: { ...money, cashDifference: this.cashDiff(s, money) } });
    }
    return out;
  }

  /** One shift with its money. Manager and up, or the cashier it belongs to. */
  async detail(restaurantId: string, shiftId: string, userId: string, role: string) {
    const shift = await this.prisma.client.shift.findFirst({
      where: { id: shiftId, restaurantId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!shift) throw errors.shiftNotFound();
    const manager = role === 'OWNER' || role === 'MANAGER';
    if (!manager && shift.userId !== userId) throw errors.shiftNotYours();
    // A closed shift is history: the cashier starts a fresh record with his next
    // shift, and only the owner and the manager can read a closed one. His own
    // open shift, and the reports handed back by the close itself, stay his.
    if (!manager && shift.status === 'CLOSED') throw errors.shiftNotFound();
    const money = await this.money(restaurantId, shift);
    const reports = await this.reports(restaurantId, shift.id, role);
    // Tables the floor cleared during this shift, with who cleared them: the log
    // answers "who emptied table 4 and when" without reading the order trail.
    const cleared = await this.prisma.client.tableSession.findMany({
      where: {
        restaurantId,
        closeReason: 'CLEARED',
        closedAt: { gte: shift.openedAt, ...(shift.closedAt ? { lte: shift.closedAt } : {}) },
      },
      orderBy: { closedAt: 'asc' },
      select: { closedAt: true, table: { select: { id: true, name: true } }, closedBy: { select: { id: true, name: true } } },
    });
    const { channels, ...rest } = money;
    return {
      ...this.view(shift),
      // The channel breakdown is the owner's and the manager's: a cashier's shift
      // money carries the per-type rows but never the channel section.
      money: { ...rest, cashDifference: this.cashDiff(shift, money), ...(manager ? { channels } : {}) },
      reports,
      clearedTables: cleared.map((c) => ({
        tableId: c.table.id,
        tableName: c.table.name,
        at: c.closedAt,
        byName: c.closedBy?.name ?? null,
      })),
    };
  }

  private cashDiff(
    s: { openingCash: unknown; countedCash: unknown },
    money: ShiftMoney,
  ): number | null {
    if (s.countedCash === null || s.countedCash === undefined) return null;
    const cash = money.byMethod.find((m) => m.method === 'CASH')?.amount ?? 0;
    return round2(Number(s.countedCash) - Number(s.openingCash ?? 0) - cash);
  }
}
