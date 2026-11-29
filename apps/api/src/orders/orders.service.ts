import { Injectable } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';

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

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  list(restaurantId: string, status: OrderStatus | undefined, limit = 50) {
    return this.prisma.client.order.findMany({
      where: { restaurantId, ...(status ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: limit,
      include: { items: true },
    });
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
    return this.prisma.client.order.update({
      where: { id: order.id },
      data: { status: next },
      include: { items: true },
    });
  }

  /** Attach or update the courier on an order. Phone is stored digits-only. */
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
