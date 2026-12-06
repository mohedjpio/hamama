import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as QRCode from 'qrcode';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { owesNothing, owesNothingWhere } from '../orders/table-settlement';
import { resolvePublicBase } from '../common/public-base';
import { CreateTableDto, ReorderTablesDto, UpdateTableDto } from './dto/tables.dto';

/** 24 url-safe characters: enough that a table's QR cannot be guessed from another one. */
const newToken = () => randomBytes(18).toString('base64url');

const TABLE_SELECT = {
  id: true,
  name: true,
  capacity: true,
  token: true,
  sortOrder: true,
  createdAt: true,
} as const;

@Injectable()
export class TablesService {
  constructor(private readonly prisma: PrismaService) {}

  list(restaurantId: string) {
    return this.prisma.client.diningTable.findMany({
      where: { restaurantId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: TABLE_SELECT,
    });
  }

  /**
   * The floor as the till sees it: every table with what is still open on it.
   * Restaurant-wide on purpose, so a table order shows whichever till took it.
   * `waitingForShift` is the held state: orders written while no shift was open.
   */
  async board(restaurantId: string) {
    const tables = await this.prisma.client.diningTable.findMany({
      where: { restaurantId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, name: true, capacity: true, sortOrder: true },
    });
    // A table is occupied while a party is still sitting at it. The party is the
    // open table session: it opens with the first order and closes only when the
    // last order on the table has been collected, so a round that is already paid
    // keeps its table occupied for the next round.
    const sessions = await this.prisma.client.tableSession.findMany({
      where: { tableId: { in: tables.map((t) => t.id) }, closedAt: null },
      orderBy: { openedAt: 'desc' },
      select: { id: true, tableId: true },
    });
    const liveSession = new Map<string, string>();
    for (const s of sessions) if (!liveSession.has(s.tableId)) liveSession.set(s.tableId, s.id);
    const liveSessionIds = [...liveSession.values()];

    const [orders, openShifts, restaurant] = await Promise.all([
      this.prisma.client.order.findMany({
        where: {
          restaurantId,
          type: 'DINE_IN',
          tableId: { not: null },
          status: { not: 'CANCELLED' },
          // Everything still owed, plus the orders of the party still sitting
          // even when they are paid. A completed order that was never collected
          // keeps the table occupied and shows as owing, because that cash is
          // still in the drawer's future.
          OR: [{ NOT: owesNothingWhere }, { sessionId: { in: liveSessionIds } }],
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, orderNumber: true, tableId: true, customerName: true,
          total: true, status: true, createdAt: true, shiftId: true, sessionId: true,
          collectedAt: true, paymentMethod: true, paymentStatus: true,
        },
      }),
      this.prisma.client.shift.count({ where: { restaurantId, status: 'OPEN' } }),
      this.prisma.client.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { currency: true } }),
    ]);

    const byTable = new Map<string, typeof orders>();
    for (const o of orders) {
      if (!o.tableId) continue;
      const arr = byTable.get(o.tableId) ?? [];
      arr.push(o);
      byTable.set(o.tableId, arr);
    }

    return {
      shiftOpen: openShifts > 0,
      currency: restaurant.currency,
      tables: tables.map((t) => {
        const sessionId = liveSession.get(t.id) ?? null;
        const all = byTable.get(t.id) ?? [];
        const paid = (o: typeof all[number]) => owesNothing(o);
        // The party's orders: everything unpaid, plus what the sitting party has
        // already paid for.
        const rows = all.filter((o) => !paid(o) || o.sessionId === sessionId);
        const unpaid = rows.filter((o) => !paid(o));
        const sum = unpaid.reduce((n, o) => n + Number(o.total), 0);
        const owed = unpaid.filter((o) => o.status === 'COMPLETED').reduce((n, o) => n + Number(o.total), 0);
        // free: no party sitting and nothing owed. owing: something is done but
        // unpaid. waiting: nothing has reached a kitchen yet because no till was
        // open. busy: a party is at the table.
        const state: 'FREE' | 'BUSY' | 'OWING' | 'WAITING' = rows.length === 0
          ? 'FREE'
          : owed > 0
            ? 'OWING'
            : rows.every((o) => o.shiftId === null)
              ? 'WAITING'
              : 'BUSY';
        return {
          id: t.id,
          name: t.name,
          capacity: t.capacity,
          state,
          orders: rows.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            guestName: o.customerName,
            total: o.total,
            status: o.status,
            createdAt: o.createdAt,
            // Written while no till was open: it has not reached a kitchen yet.
            queued: o.shiftId === null,
            // Paid already, and the party is still sitting: the till sees which
            // round is settled without leaving the floor.
            collected: paid(o),
          })),
          openCount: rows.length,
          openTotal: String(Math.round(sum * 100) / 100),
          owedTotal: String(Math.round(owed * 100) / 100),
          waitingForShift: state === 'WAITING',
        };
      }),
    };
  }

  /**
   * Staff clears a table: the party has left, so its session closes. Money first:
   * a table that still owes anything is refused with the amount, because clearing
   * it would hide cash the shift is answerable for. Clearing a free table is a
   * no-op - there is no session to close - and nothing here touches an order,
   * a collection or the table itself.
   */
  async clear(restaurantId: string, tableId: string, userId: string) {
    const table = await this.prisma.client.diningTable.findFirst({
      where: { id: tableId, restaurantId },
      select: { id: true, name: true },
    });
    if (!table) throw errors.tableNotFound();

    const session = await this.prisma.client.tableSession.findFirst({
      where: { tableId, restaurantId, closedAt: null },
      orderBy: { openedAt: 'desc' },
      select: { id: true, openedAt: true },
    });
    if (!session) return { cleared: false, tableId, tableName: table.name, reason: 'FREE' as const };

    const owing = await this.prisma.client.order.findMany({
      where: { restaurantId, sessionId: session.id, status: { not: 'CANCELLED' }, NOT: owesNothingWhere },
      select: { total: true },
    });
    if (owing.length > 0) {
      const amount = owing.reduce((n, o) => n + Number(o.total), 0);
      const restaurant = await this.prisma.client.restaurant.findUniqueOrThrow({
        where: { id: restaurantId },
        select: { currency: true },
      });
      throw errors.tableOwesMoney(String(Math.round(amount * 100) / 100), restaurant.currency);
    }

    const closedAt = new Date();
    await this.prisma.client.tableSession.update({
      where: { id: session.id },
      data: { closedAt, closeReason: 'CLEARED', closedByUserId: userId },
    });
    const by = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
    return {
      cleared: true,
      tableId,
      tableName: table.name,
      sessionId: session.id,
      closedAt,
      clearedBy: by ? { userId: by.id, name: by.name } : null,
    };
  }

  async create(restaurantId: string, dto: CreateTableDto) {
    // New tables go to the end of the owner's order.
    const count = await this.prisma.client.diningTable.count({ where: { restaurantId } });
    return this.prisma.client.diningTable
      .create({
        data: {
          restaurantId,
          name: dto.name.trim(),
          capacity: dto.capacity ?? null,
          token: newToken(),
          sortOrder: count,
        },
        select: TABLE_SELECT,
      })
      .catch((e) => {
        if ((e as { code?: string }).code === 'P2002') throw errors.tableNameTaken();
        throw e;
      });
  }

  async update(restaurantId: string, tableId: string, dto: UpdateTableDto) {
    const existing = await this.prisma.client.diningTable.findFirst({
      where: { id: tableId, restaurantId },
      select: { id: true },
    });
    if (!existing) throw errors.tableNotFound();

    return this.prisma.client.diningTable
      .update({
        where: { id: tableId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
        },
        select: TABLE_SELECT,
      })
      .catch((e) => {
        if ((e as { code?: string }).code === 'P2002') throw errors.tableNameTaken();
        throw e;
      });
  }

  /**
   * Manual, owner-only: kill the code printed for this table and issue a new one.
   * Every copy already on the floor stops working, which is the point when a
   * code has leaked or been photographed off the premises.
   */
  async rotateToken(restaurantId: string, tableId: string) {
    const existing = await this.prisma.client.diningTable.findFirst({
      where: { id: tableId, restaurantId },
      select: { id: true },
    });
    if (!existing) throw errors.tableNotFound();
    return this.prisma.client.diningTable.update({
      where: { id: tableId },
      data: { token: newToken() },
      select: TABLE_SELECT,
    });
  }

  /**
   * Removing a table never touches history: the token and the row go, and any
   * order already placed from it keeps its own snapshot of the table name.
   */
  async remove(restaurantId: string, tableId: string) {
    const { count } = await this.prisma.client.diningTable.deleteMany({
      where: { id: tableId, restaurantId },
    });
    if (count !== 1) throw errors.tableNotFound();
  }

  /** Reorder the whole sheet; every id must be a table of this restaurant. */
  async reorder(restaurantId: string, dto: ReorderTablesDto) {
    const count = await this.prisma.client.diningTable.count({
      where: { restaurantId, id: { in: dto.orderedIds } },
    });
    if (count !== dto.orderedIds.length) {
      throw errors.badRequest('REORDER_IDS_INVALID', 'Every id must be a table of this restaurant');
    }
    await this.prisma.$transaction(
      dto.orderedIds.map((id, index) =>
        this.prisma.client.diningTable.update({ where: { id }, data: { sortOrder: index } }),
      ),
    );
    return this.list(restaurantId);
  }

  /** The public menu URL a table's QR encodes: the shop's menu plus that table's token. */
  async qrUrl(restaurantId: string, tableId: string) {
    const table = await this.prisma.client.diningTable.findFirst({
      where: { id: tableId, restaurantId },
      select: { token: true, name: true },
    });
    if (!table) throw errors.tableNotFound();
    const restaurant = await this.prisma.client.restaurant.findUnique({
      where: { id: restaurantId },
      select: { slug: true },
    });
    if (!restaurant) throw errors.restaurantNotFound();
    return {
      name: table.name,
      url: `${resolvePublicBase()}/m/${restaurant.slug}?t=${table.token}`,
    };
  }

  /** Print-ready QR: SVG scales without a blurry edge at any label size. */
  async qrSvg(restaurantId: string, tableId: string): Promise<string> {
    const { url } = await this.qrUrl(restaurantId, tableId);
    return QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  }
}
