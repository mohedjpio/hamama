import { Inject, Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { ORDER_NOTIFIER } from '../notifications/notifications.module';
import { OrderNotifier } from '../notifications/order-notifier';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { OrderEventsService } from './order-events.service';
import { SubscriptionsService } from '../billing/subscriptions.service';

/** Forward-only flow; cancel is allowed until the order is done. */
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  // Out for delivery is optional: a pickup order completes straight from READY.
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

/** What the kitchen screen works on, and the only statuses a kitchen account may set. */
export const KITCHEN_STATUSES: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY'];
export const KITCHEN_TARGETS: OrderStatus[] = ['PREPARING', 'READY'];

/** Statuses an order can leave the kitchen screen for. */
const KITCHEN_EXIT_STATUSES: string[] = ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

/**
 * What the kitchen stream may carry for a status event. In-scope statuses
 * pass through unchanged. When an order leaves the kitchen's scope the kitchen
 * only gets a redacted "gone" signal (no status value, no type), so its screen
 * can drop the ticket at once instead of waiting for the 20s poll. Anything
 * else (e.g. NEW) is not sent. Never carries customer data or money.
 */
export function kitchenStatusEvent<E extends { restaurantId: string; orderId: string; orderNumber: number; status: string; type: 'DELIVERY' | 'PICKUP' }>(
  event: E,
): E | { restaurantId: string; orderId: string; orderNumber: number; status: 'GONE' } | null {
  if (KITCHEN_STATUSES.includes(event.status as OrderStatus)) return event;
  if (KITCHEN_EXIT_STATUSES.includes(event.status)) {
    return { restaurantId: event.restaurantId, orderId: event.orderId, orderNumber: event.orderNumber, status: 'GONE' };
  }
  return null;
}

/** PII-free view for the kitchen: no customer name/phone/address and no money. */
function kitchenView(o: {
  id: string; orderNumber: number; status: OrderStatus; type: string; customerNotes: string | null; createdAt: Date;
  items: { id: string; productName: string; variantName: string | null; quantity: number; modifiers: unknown }[];
}) {
  return {
    id: o.id, orderNumber: o.orderNumber, status: o.status, type: o.type,
    notes: o.customerNotes, createdAt: o.createdAt,
    items: o.items.map((i) => ({ id: i.id, name: i.productName, variant: i.variantName, quantity: i.quantity,
      // option names only: prices are not the kitchen's business
      modifiers: Array.isArray(i.modifiers) ? (i.modifiers as { group?: string; option?: string }[]).map((m) => ({ group: m.group, option: m.option })) : [],
    })),
  };
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger('OrdersService');

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ORDER_NOTIFIER) private readonly notifier: OrderNotifier,
    private readonly events: OrderEventsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  list(restaurantId: string, status: OrderStatus | undefined, limit = 50) {
    return this.prisma.client.order.findMany({
      where: { restaurantId, ...(status ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: limit,
      include: { items: true },
    });
  }

  async listForKitchen(restaurantId: string, status: OrderStatus | undefined, limit = 50) {
    if (status && !KITCHEN_STATUSES.includes(status)) throw errors.forbiddenRole();
    const rows = await this.prisma.client.order.findMany({
      where: { restaurantId, status: status ?? { in: KITCHEN_STATUSES } },
      orderBy: { createdAt: 'asc' },
      take: limit,
      include: { items: true },
    });
    return rows.map(kitchenView);
  }

  async getForKitchen(restaurantId: string, orderId: string) {
    const order = await this.get(restaurantId, orderId);
    if (!KITCHEN_STATUSES.includes(order.status)) throw errors.forbiddenRole();
    return kitchenView(order);
  }

  async get(restaurantId: string, orderId: string) {
    const order = await this.prisma.client.order.findFirst({
      where: { id: orderId, restaurantId },
      include: { items: true },
    });
    if (!order) throw errors.orderNotFound();
    return order;
  }

  async updateStatus(restaurantId: string, orderId: string, next: OrderStatus) {
    const order = await this.get(restaurantId, orderId);
    if (!TRANSITIONS[order.status].includes(next)) {
      throw errors.badRequest(
        'ORDER_STATUS_INVALID',
        `Cannot move an order from ${order.status} to ${next}`,
      );
    }
    const updated = await this.prisma.client.order.update({
      where: { id: order.id },
      data: { status: next },
      include: { items: true, restaurant: { select: { name: true } } },
    });

    this.prisma.afterCommit(() => this.events.publishStatus({
      restaurantId, orderId: order.id, orderNumber: order.orderNumber, status: next, type: order.type,
    }));

    // Customer notification (WhatsApp/SMS) is best-effort: a provider
    // failure must never fail the status change itself.
    this.notifier
      .sendOrderStatus({
        customerPhone: order.customerPhone,
        orderNumber: order.orderNumber,
        status: next,
        restaurantName: updated.restaurant.name,
      })
      .catch((e) => this.logger.warn(`Customer notification failed: ${(e as Error).message}`));

    return updated;
  }

  /** Attach or update the courier on an order. Phone is stored digits-only. */
  /** Couriers of this restaurant, for the cashier's picker. */
  async listCouriers(restaurantId: string) {
    const rows = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: 'COURIER' },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ userId: r.userId, name: r.user.name, email: r.user.email }));
  }

  /** Assigns (or, with null, unassigns) a courier on an open DELIVERY order. */
  async assignCourier(restaurantId: string, orderId: string, courierUserId: string | null) {
    const order = await this.get(restaurantId, orderId);
    if (order.type !== 'DELIVERY' || order.status === 'COMPLETED' || order.status === 'CANCELLED') throw errors.orderNotAssignable();
    if (!courierUserId) {
      return this.prisma.client.order.update({
        where: { id: order.id }, data: { courierUserId: null, courierAssignedAt: null }, include: { items: true },
      });
    }
    const member = await this.prisma.client.restaurantMember.findUnique({
      where: { restaurantId_userId: { restaurantId, userId: courierUserId } },
      include: { user: { select: { name: true } } },
    });
    if (!member || member.role !== 'COURIER') throw errors.courierInvalid();
    await this.assertCourierSeat(restaurantId, courierUserId);
    return this.prisma.client.order.update({
      where: { id: order.id },
      data: { courierUserId, courierAssignedAt: new Date(), courierName: member.user.name },
      include: { items: true },
    });
  }

  /**
   * The plan caps how many courier accounts may work at once. Invitations enforce
   * it going in; this enforces it on the way out, so a downgraded restaurant keeps
   * the oldest couriers in the slots and cannot put a courier past the cap to work.
   */
  private async assertCourierSeat(restaurantId: string, courierUserId: string) {
    const eff = await this.subscriptions.effectivePlan(restaurantId);
    const max = eff?.plan.maxCouriers ?? 0;
    const couriers = await this.prisma.client.restaurantMember.findMany({
      where: { restaurantId, role: 'COURIER' },
      orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
      select: { userId: true },
    });
    const seat = couriers.findIndex((c) => c.userId === courierUserId);
    if (seat < 0 || seat >= max) throw errors.courierLimitReached();
  }

  async updateCourier(restaurantId: string, orderId: string, name: string | null, phone: string | null) {
    const order = await this.get(restaurantId, orderId);
    const digits = phone ? phone.replace(/[^0-9]/g, '') : null;
    if (digits && (digits.length < 8 || digits.length > 15)) {
      throw errors.badRequest('COURIER_PHONE_INVALID', 'Courier phone must be 8-15 digits');
    }
    return this.prisma.client.order.update({
      where: { id: order.id },
      data: {
        courierName: name?.trim() || null,
        courierPhone: digits,
      },
      include: { items: true },
    });
  }
}
