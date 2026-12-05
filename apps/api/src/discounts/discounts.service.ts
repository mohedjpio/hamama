import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { errors } from '../common/errors';
import { CreateDiscountPresetDto, UpdateDiscountPresetDto } from './dto/discounts.dto';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The shop's own discounts: the presets the manager or the owner defines once and
 * the till offers as choices, and the record of every discount actually given.
 * The money lives on the order; nothing here rewrites it.
 */
@Injectable()
export class DiscountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
  ) {}

  /** A preset has to be a real reduction: above zero, and a percentage at most 100. */
  private assertValue(kind: string, value: number) {
    if (!(value > 0) || (kind === 'PERCENT' && value > 100)) throw errors.orderDiscountInvalid();
  }

  /** Active presets for the till; the manager's list also shows the deactivated ones. */
  async listPresets(restaurantId: string, includeInactive: boolean) {
    const rows = await this.prisma.client.discountPreset.findMany({
      where: { restaurantId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, name: true, kind: true, value: true, isActive: true, createdAt: true, updatedAt: true, createdBy: { select: { name: true } } },
    });
    return rows.map((p) => ({ ...p, value: Number(p.value), createdByName: p.createdBy?.name ?? null, createdBy: undefined }));
  }

  async createPreset(restaurantId: string, dto: CreateDiscountPresetDto, actorUserId: string) {
    this.assertValue(dto.kind, dto.value);
    const p = await this.prisma.client.discountPreset.create({
      data: {
        restaurantId, name: dto.name.trim(), kind: dto.kind,
        value: new Prisma.Decimal(dto.value.toFixed(2)), createdByUserId: actorUserId,
      },
    });
    return { ...p, value: Number(p.value) };
  }

  async updatePreset(restaurantId: string, presetId: string, dto: UpdateDiscountPresetDto) {
    const preset = await this.prisma.client.discountPreset.findFirst({ where: { id: presetId, restaurantId } });
    if (!preset) throw errors.discountPresetNotFound();
    const kind = dto.kind ?? preset.kind;
    const value = dto.value ?? Number(preset.value);
    if (dto.kind !== undefined || dto.value !== undefined) this.assertValue(kind, value);
    const p = await this.prisma.client.discountPreset.update({
      where: { id: presetId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        ...(dto.value !== undefined ? { value: new Prisma.Decimal(dto.value.toFixed(2)) } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
    return { ...p, value: Number(p.value) };
  }

  /**
   * Every discount given in a window, with the name it carried at the time. The
   * report reads the order's own copy, so renaming or deactivating a preset later
   * never changes what a past order says.
   */
  async applied(restaurantId: string, from?: string, to?: string) {
    const restaurant = await this.adminDb.restaurant.findUnique({
      where: { id: restaurantId }, select: { timezoneOffsetMinutes: true, currency: true },
    });
    const offset = restaurant?.timezoneOffsetMinutes ?? 120;
    const [window] = await this.adminDb.$queryRaw<{ start: Date; end: Date; from: string; to: string }[]>`
      SELECT (COALESCE(${from ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "start",
             ((COALESCE(${to ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date) + 1)::timestamp AT TIME ZONE make_interval(mins => ${offset}::int)) AS "end",
             COALESCE(${from ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date)::text AS "from",
             COALESCE(${to ?? null}::date, (now() AT TIME ZONE make_interval(mins => ${offset}::int))::date)::text AS "to"`;

    const rows = await this.prisma.client.order.findMany({
      where: {
        restaurantId,
        // One currency per report: a discount given under another currency is
        // not added into this range's total.
        currency: restaurant?.currency ?? 'EGP',
        discountAmount: { gt: 0 },
        discountedAt: { gte: window.start, lt: window.end },
        // A cancelled order's discount never cost the shop anything.
        status: { not: 'CANCELLED' },
      },
      orderBy: { discountedAt: 'desc' },
      select: {
        id: true, orderNumber: true, discountedAt: true, discountKind: true, discountValue: true,
        discountAmount: true, discountReason: true, discountPresetName: true, collectedAt: true,
        discountedBy: { select: { name: true } },
      },
    });

    const list = rows.map((r) => ({
      orderId: r.id,
      orderNumber: r.orderNumber,
      at: r.discountedAt,
      appliedBy: r.discountedBy?.name ?? null,
      presetName: r.discountPresetName,
      manual: !r.discountPresetName,
      kind: r.discountKind,
      value: Number(r.discountValue ?? 0),
      amount: round2(Number(r.discountAmount)),
      reason: r.discountReason,
      collected: !!r.collectedAt,
    }));

    // The calendar day at the restaurant's own offset: shift, then read UTC.
    const dayOf = (d: Date | null) => (d ? new Date(d.getTime() + offset * 60_000).toISOString().slice(0, 10) : '');
    const byDayMap = new Map<string, { date: string; count: number; amount: number }>();
    for (const r of list) {
      const date = dayOf(r.at);
      const cur = byDayMap.get(date) ?? { date, count: 0, amount: 0 };
      cur.count += 1;
      cur.amount = round2(cur.amount + r.amount);
      byDayMap.set(date, cur);
    }

    return {
      from: window.from,
      to: window.to,
      timezoneOffsetMinutes: offset,
      currency: restaurant?.currency ?? 'EGP',
      count: list.length,
      totalDiscount: round2(list.reduce((n, r) => n + r.amount, 0)),
      byDay: [...byDayMap.values()].sort((a, b) => b.date.localeCompare(a.date)),
      rows: list,
    };
  }
}
