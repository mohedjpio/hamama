import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { normalizePhone } from './public-orders.service';
import { MenuPricingService } from './menu-pricing.service';
import { OrderEventsService } from './order-events.service';
import { ApplyDiscountDto, EditOrderDto } from './dto/orders.dto';
import { discountAmountFor, orderTotal } from './order-pricing';
import { OrdersService } from './orders.service';
import { OrderReadService } from './orders-read.service';

/**
 * Changing an order after it exists: editing it in place, putting a discount on
 * it and taking one back off. These three share the same gates (the restaurant's
 * edit password, a closed order refusing edits, money that is already collected)
 * and the same edit log, which is why they are one file. Reads and the order's
 * other moves stay in OrdersService.
 */
@Injectable()
export class OrderEditsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly reads: OrderReadService,
    private readonly pricing: MenuPricingService,
    private readonly events: OrderEventsService,
  ) {}

  /**
   * Edits an open order in place. The order keeps its number, creation time and
   * shift; items, delivery and the totals are recomputed from what is saved, so
   * every report that reads orders reads the new values. One transaction writes
   * the changes and the edit-log row (who, when, field by field from -> to).
   *
   * Decisions: a delivered or cancelled order is closed (its cash and shift are
   * settled), so it cannot be edited. Once the money is paid or collected, items,
   * delivery and payment method are locked and the rest can still be corrected.
   * An order already out for delivery stays a delivery, and only a manager or the
   * owner can swap its courier (the cashier lock that already exists).
   */
  async editOrder(restaurantId: string, orderId: string, dto: EditOrderDto, actorUserId: string, actorRole?: string) {
    const order = await this.reads.get(restaurantId, orderId);
    await this.orders.assertEditPassword(restaurantId, actorRole, dto.editPassword);
    // A pure collection correction is not an edit of the order: the food is gone,
    // but how the money came in can still be wrong while the shift is open. Every
    // other field stays closed on a delivered or cancelled order.
    const otherFields = (['customerName', 'customerPhone', 'customerAddress', 'customerNotes', 'type',
      'deliveryZoneId', 'paymentMethod', 'courierUserId', 'items'] as const)
      .some((k) => (dto as Record<string, unknown>)[k] !== undefined);
    const correctionOnly = dto.collectedMethod !== undefined && !otherFields;
    if (!correctionOnly && (order.status === 'COMPLETED' || order.status === 'CANCELLED')) throw errors.orderNotEditable();

    const changes: { field: string; from: string; to: string }[] = [];
    const data: Prisma.OrderUpdateInput = {};
    const money = order.paymentStatus === 'PAID' || !!order.collectedMethod;
    const lineText = (l: { productName: string; variantName: string | null; quantity: number }) =>
      `${l.quantity}× ${l.productName}${l.variantName ? ` · ${l.variantName}` : ''}`;

    // plain fields
    if (dto.customerName !== undefined && dto.customerName.trim() !== order.customerName) {
      changes.push({ field: 'customerName', from: order.customerName, to: dto.customerName.trim() });
      data.customerName = dto.customerName.trim();
    }
    if (dto.customerPhone !== undefined) {
      const phone = normalizePhone(dto.customerPhone);
      if (phone.length < 8 || phone.length > 15) throw errors.badRequest('ORDER_PHONE_INVALID', 'Phone number must be 8-15 digits');
      if (phone !== order.customerPhone) {
        changes.push({ field: 'customerPhone', from: order.customerPhone, to: phone });
        data.customerPhone = phone;
      }
    }
    if (dto.customerAddress !== undefined && (dto.customerAddress.trim() || null) !== order.customerAddress) {
      changes.push({ field: 'customerAddress', from: order.customerAddress ?? '', to: dto.customerAddress.trim() });
      data.customerAddress = dto.customerAddress.trim() || null;
    }
    if (dto.customerNotes !== undefined && (dto.customerNotes.trim() || null) !== order.customerNotes) {
      changes.push({ field: 'customerNotes', from: order.customerNotes ?? '', to: dto.customerNotes.trim() });
      data.customerNotes = dto.customerNotes.trim() || null;
    }

    // items: keep a line by id (price stays as ordered), add a line by product (priced now)
    let itemsTotal = new Prisma.Decimal(order.subtotal);
    let itemsChanged = false;
    const keep: { id: string; quantity: number; lineTotal: Prisma.Decimal }[] = [];
    let newLines: Prisma.OrderItemCreateWithoutOrderInput[] = [];
    if (dto.items) {
      const adds: NonNullable<EditOrderDto['items']> = [];
      for (const it of dto.items) {
        if (it.orderItemId) {
          const existing = order.items.find((x) => x.id === it.orderItemId);
          if (!existing) throw errors.badRequest('ORDER_ITEM_INVALID', 'That line does not belong to this order');
          keep.push({ id: existing.id, quantity: it.quantity, lineTotal: new Prisma.Decimal(existing.unitPrice).mul(it.quantity) });
        } else if (it.productId) {
          adds.push(it);
        } else {
          throw errors.badRequest('ORDER_ITEM_INVALID', 'Each line needs an existing line or a product');
        }
      }
      if (adds.length) {
        const priced = await this.pricing.priceItems(restaurantId, adds as never);
        newLines = priced.itemCreates;
      }
      itemsTotal = keep.reduce((a, k) => a.add(k.lineTotal), new Prisma.Decimal(0))
        .add(newLines.reduce((a, l) => a.add(l.lineTotal as Prisma.Decimal), new Prisma.Decimal(0)));
      const before = order.items.map(lineText);
      const after = [
        ...keep.map((k) => lineText({ ...order.items.find((x) => x.id === k.id)!, quantity: k.quantity })),
        ...newLines.map((l) => lineText(l as { productName: string; variantName: string | null; quantity: number })),
      ];
      itemsChanged = before.join('\n') !== after.join('\n');
      if (itemsChanged) changes.push({ field: 'items', from: before.join('\n'), to: after.join('\n') });
    }

    // delivery vs pickup, zone and fee
    const nextType = dto.type ?? order.type;
    let fee = new Prisma.Decimal(order.deliveryFee);
    let zone = order.deliveryZone;
    const typeChanged = nextType !== order.type;
    if (typeChanged && nextType === 'PICKUP' && order.status === 'OUT_FOR_DELIVERY') throw errors.orderEditTypeOnTheWay();
    if (typeChanged || dto.deliveryZoneId) {
      if (nextType === 'PICKUP') { fee = new Prisma.Decimal(0); zone = null; }
      else {
        const r = await this.pricing.resolveDelivery(restaurantId, 'DELIVERY', dto.deliveryZoneId, itemsTotal);
        fee = r.deliveryFee; zone = r.deliveryZoneName;
      }
    }
    if (typeChanged) {
      changes.push({ field: 'type', from: order.type, to: nextType });
      data.type = nextType;
    }
    if (zone !== order.deliveryZone || !fee.equals(order.deliveryFee)) {
      changes.push({ field: 'delivery', from: `${order.deliveryZone ?? '-'} · ${order.deliveryFee}`, to: `${zone ?? '-'} · ${fee}` });
      data.deliveryFee = fee; data.deliveryZone = zone;
    }

    // payment method
    if (dto.paymentMethod && dto.paymentMethod !== order.paymentMethod) {
      if (dto.paymentMethod === 'ONLINE') throw errors.orderEditOnlinePayment();
      changes.push({ field: 'paymentMethod', from: order.paymentMethod, to: dto.paymentMethod });
      data.paymentMethod = dto.paymentMethod;
    }

    // how the money came in. A correction, not a re-collection: it is allowed
    // only while the shift that owns the order is still open, because a closed
    // shift's cash and per-method totals are final. An order with no shift has
    // no shift totals to move, so it can be corrected at any time.
    if (dto.collectedMethod !== undefined && dto.collectedMethod !== order.collectedMethod) {
      if (order.paymentMethod !== 'CASH') throw errors.collectedMethodNotAllowed();
      if (order.shiftId) {
        const owning = await this.prisma.client.shift.findUnique({
          where: { id: order.shiftId }, select: { status: true },
        });
        if (!owning || owning.status === 'CLOSED') throw errors.orderShiftClosed();
      }
      changes.push({ field: 'collectedMethod', from: order.collectedMethod ?? '', to: dto.collectedMethod });
      data.collectedMethod = dto.collectedMethod;
    }

    // courier
    const wantCourier = dto.courierUserId;
    let courierChange: { courierUserId: string | null; courierName: string | null; courierPhone: string | null } | null = null;
    if (nextType === 'PICKUP' && order.courierUserId) {
      courierChange = { courierUserId: null, courierName: null, courierPhone: null };
    } else if (wantCourier !== undefined && wantCourier !== order.courierUserId) {
      if (actorRole === 'CASHIER' && order.status === 'OUT_FOR_DELIVERY') throw errors.courierLocked();
      if (nextType !== 'DELIVERY') throw errors.orderNotAssignable();
      if (wantCourier === null) courierChange = { courierUserId: null, courierName: null, courierPhone: null };
      else {
        const member = await this.prisma.client.restaurantMember.findUnique({
          where: { restaurantId_userId: { restaurantId, userId: wantCourier } },
          include: { user: { select: { name: true } } },
        });
        if (!member || member.role !== 'COURIER') throw errors.courierInvalid();
        await this.orders.assertCourierSeat(restaurantId, wantCourier);
        courierChange = { courierUserId: wantCourier, courierName: member.user.name, courierPhone: member.phone ? member.phone.replace(/[^0-9]/g, '') || null : null };
      }
    }
    if (courierChange) {
      changes.push({ field: 'courier', from: order.courierName ?? '', to: courierChange.courierName ?? '' });
    }

    if (changes.length === 0) return (await this.reads.decorate(restaurantId, [order], actorRole, actorUserId))[0];

    // Money is settled once paid or collected: items, delivery and payment method are locked then.
    const touchesMoney = itemsChanged || typeChanged || changes.some((c) => c.field === 'delivery' || c.field === 'paymentMethod');
    if (money && touchesMoney) throw errors.orderEditMoneyLocked();

    // A discount already on the order follows the new bill: a percentage is taken
    // again on the new subtotal, a fixed amount stays as it was. An edit that
    // would leave the discount bigger than the bill is refused, not silently shrunk.
    let discount = new Prisma.Decimal(order.discountAmount);
    if (order.discountKind) {
      discount = discountAmountFor(order.discountKind, new Prisma.Decimal(order.discountValue ?? 0), itemsTotal);
      if (discount.gt(orderTotal({ subtotal: itemsTotal, deliveryFee: fee }))) throw errors.orderDiscountTooLarge();
      if (!discount.equals(order.discountAmount)) {
        changes.push({ field: 'discount', from: String(order.discountAmount), to: String(discount) });
        data.discountAmount = discount;
      }
    }

    const total = orderTotal({ subtotal: itemsTotal, deliveryFee: fee, discountAmount: discount });
    if (!total.equals(order.total)) changes.push({ field: 'total', from: String(order.total), to: String(total) });
    data.subtotal = itemsTotal;
    data.total = total;
    if (courierChange) {
      data.courier = courierChange.courierUserId ? { connect: { id: courierChange.courierUserId } } : { disconnect: true };
      data.courierAssignedAt = courierChange.courierUserId ? new Date() : null;
      data.courierName = courierChange.courierName;
      data.courierPhone = courierChange.courierPhone;
    }

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (dto.items) {
        await tx.orderItem.deleteMany({ where: { orderId: order.id, id: { notIn: keep.map((k) => k.id) } } });
        for (const k of keep) await tx.orderItem.update({ where: { id: k.id }, data: { quantity: k.quantity, lineTotal: k.lineTotal } });
        for (const l of newLines) await tx.orderItem.create({ data: { ...l, order: { connect: { id: order.id } } } as never });
      }
      // Conditional on the version this edit read: if anything moved underneath
      // (another edit, a settle, a courier delivery), the whole edit is refused
      // instead of writing totals computed from a stale read.
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (claimed.count !== 1) throw errors.orderChangedUnderYou();
      await tx.orderEditLog.create({ data: { orderId: order.id, actorUserId, changes } });
    });

    // Same status, fresh content: the kitchen and the other tills reload the order.
    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: order.status, type: nextType,
    }));
    return (await this.reads.decorate(restaurantId, [await this.reads.get(restaurantId, order.id)], actorRole, actorUserId))[0];
  }

  /**
   * A discount at the till, as a fixed amount or a percentage of the food. It is
   * real money: the order's total drops by it, and the collected amount, the shift
   * close, the day report and the receipt all read that total, so they follow.
   * Gated exactly like editing an order: a cashier and a manager type the
   * restaurant's edit password, the owner is not asked.
   *
   * A percentage comes off the subtotal only, never the delivery fee: the courier
   * is paid for the trip whatever the guest was given off. A discount never takes
   * the total below zero (it is refused), and never lands on an order whose money
   * is already collected.
   */
  async applyDiscount(
    restaurantId: string,
    orderId: string,
    dto: ApplyDiscountDto,
    actorUserId: string,
    actorRole?: string,
  ) {
    const order = await this.reads.get(restaurantId, orderId);
    // The discount asks everyone for the password, the owner included.
    await this.orders.assertDiscountPassword(restaurantId, dto.editPassword);
    // The money first: a collected order is the sharper reason, whether or not its
    // status has caught up with the payment.
    if (order.collectedAt) throw errors.orderAlreadyCollected();
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotEditable();

    // A preset carries its own kind and value; the manual fields stay for when no
    // preset fits. The preset's name is copied onto the order, so renaming it
    // later never rewrites what this order says.
    let kind: 'AMOUNT' | 'PERCENT';
    let value: Prisma.Decimal;
    let preset: { id: string; name: string } | null = null;
    if (dto.presetId) {
      const p = await this.prisma.client.discountPreset.findFirst({ where: { id: dto.presetId, restaurantId } });
      if (!p) throw errors.discountPresetNotFound();
      if (!p.isActive) throw errors.discountPresetInactive();
      kind = p.kind === 'PERCENT' ? 'PERCENT' : 'AMOUNT';
      value = new Prisma.Decimal(p.value);
      preset = { id: p.id, name: p.name };
    } else {
      if (dto.kind === undefined || dto.value === undefined) throw errors.orderDiscountInvalid();
      kind = dto.kind;
      value = new Prisma.Decimal(dto.value.toFixed(2));
    }
    if (value.lte(0)) throw errors.orderDiscountInvalid();
    if (kind === 'PERCENT' && value.gt(100)) throw errors.orderDiscountInvalid();

    const subtotal = new Prisma.Decimal(order.subtotal);
    const fee = new Prisma.Decimal(order.deliveryFee);
    const discount = discountAmountFor(kind, value, subtotal);
    if (discount.gt(orderTotal({ subtotal, deliveryFee: fee }))) throw errors.orderDiscountTooLarge();
    const total = orderTotal({ subtotal, deliveryFee: fee, discountAmount: discount });

    const before = order.discountAmount.gt(0) ? `${order.discountKind} ${order.discountValue}` : '';
    // Enough for the entry to stand on its own: what the total was, what kind of
    // discount and how much, what the total became, and whether the password was used.
    const changes = [
      { field: 'discount', from: before, to: `${kind} ${value}` },
      ...(preset ? [{ field: 'discountPreset', from: order.discountPresetName ?? '', to: preset.name }] : []),
      { field: 'total', from: String(order.total), to: String(total) },
      { field: 'discountPassword', from: '', to: 'used' },
    ];

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // Conditional on the version this discount read, and on the money still
      // being uncollected: a settle that landed in between wins and this is refused.
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version, collectedAt: null },
        data: {
          discountAmount: discount, discountKind: kind, discountValue: value,
          discountReason: dto.reason?.trim() || null,
          discountPresetId: preset?.id ?? null, discountPresetName: preset?.name ?? null,
          discountedByUserId: actorUserId, discountedAt: new Date(),
          total, version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) {
        const now = await tx.order.findUnique({ where: { id: order.id }, select: { collectedAt: true } });
        throw now?.collectedAt ? errors.orderAlreadyCollected() : errors.orderChangedUnderYou();
      }
      await tx.orderEditLog.create({ data: { orderId: order.id, actorUserId, changes } });
    });

    // Same status, new money: the other tills reload the order and its new total.
    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: order.status, type: order.type,
    }));
    return (await this.reads.decorate(restaurantId, [await this.reads.get(restaurantId, order.id)], actorRole, actorUserId))[0];
  }

  /**
   * Taking a discount back off an order: the total returns to subtotal + fee and
   * every report follows it back. Same gate and the same log entry as applying
   * one, so a wrong discount is undoable at the till instead of only replaceable.
   * An order with no discount is left exactly as it is.
   */
  async removeDiscount(
    restaurantId: string,
    orderId: string,
    actorUserId: string,
    actorRole?: string,
    editPassword?: string,
  ) {
    const order = await this.reads.get(restaurantId, orderId);
    // Same tightening as applying one: everyone types the password, the owner too.
    await this.orders.assertDiscountPassword(restaurantId, editPassword);
    if (order.collectedAt) throw errors.orderAlreadyCollected();
    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotEditable();
    // Nothing to take off: say nothing changed rather than write an empty edit.
    if (!order.discountKind && !new Prisma.Decimal(order.discountAmount).gt(0)) {
      return (await this.reads.decorate(restaurantId, [order], actorRole, actorUserId))[0];
    }

    const total = orderTotal({ subtotal: order.subtotal, deliveryFee: order.deliveryFee });
    const before = order.discountAmount.gt(0) ? `${order.discountKind} ${order.discountValue}` : '';
    const changes = [
      { field: 'discount', from: before, to: '' },
      ...(order.discountPresetName ? [{ field: 'discountPreset', from: order.discountPresetName, to: '' }] : []),
      { field: 'total', from: String(order.total), to: String(total) },
      { field: 'discountPassword', from: '', to: 'used' },
    ];

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const claimed = await tx.order.updateMany({
        where: { id: order.id, version: order.version, collectedAt: null },
        data: {
          discountAmount: new Prisma.Decimal(0), discountKind: null, discountValue: null,
          discountReason: null, discountPresetId: null, discountPresetName: null,
          discountedByUserId: null, discountedAt: null,
          total, version: { increment: 1 },
        },
      });
      if (claimed.count !== 1) {
        const now = await tx.order.findUnique({ where: { id: order.id }, select: { collectedAt: true } });
        throw now?.collectedAt ? errors.orderAlreadyCollected() : errors.orderChangedUnderYou();
      }
      await tx.orderEditLog.create({ data: { orderId: order.id, actorUserId, changes } });
    });

    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: order.status, type: order.type,
    }));
    return (await this.reads.decorate(restaurantId, [await this.reads.get(restaurantId, order.id)], actorRole, actorUserId))[0];
  }
}
