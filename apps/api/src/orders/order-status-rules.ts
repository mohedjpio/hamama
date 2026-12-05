import { OrderStatus } from '@prisma/client';

/**
 * Which statuses belong to whom. Kept out of the services because the till, the
 * kitchen view and the courier surface all read the same lists, and importing a
 * service just for a constant would tie the three together the wrong way round.
 */

/** What the kitchen screen works on, and the only statuses a kitchen account may set. */
export const KITCHEN_STATUSES: OrderStatus[] = ['CONFIRMED', 'PREPARING', 'READY'];
export const KITCHEN_TARGETS: OrderStatus[] = ['PREPARING', 'READY'];

/** Statuses an order can leave the kitchen screen for. */
export const KITCHEN_EXIT_STATUSES: string[] = ['OUT_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];

/** The courier sees the customer's phone only while he is working the order. */
export const COURIER_ACTIVE: OrderStatus[] = ['READY', 'OUT_FOR_DELIVERY'];
