import { Prisma } from '@prisma/client';

/**
 * The money on an order, in one place.
 *
 * An order's total is written at four moments: when it is placed, when it is
 * edited, when a discount is put on, and when a discount is taken back off.
 * Those four used to do the arithmetic themselves, which meant a change to how
 * a bill is summed had to be made in four places and could be missed in one.
 * Everything below is pure: it takes numbers already read from the database and
 * returns a number. No database, no errors, no side effects.
 */

/** Money to two places: a percentage of a bill must land on a whole piastre, never a fraction of one. */
export const piastres = (n: number) => new Prisma.Decimal((Math.round(n * 100) / 100).toFixed(2));

/** What an order is made of: the food, the trip, and whatever came off. */
export type OrderBill = {
  /** What the items add up to, before delivery and before any discount. */
  subtotal: Prisma.Decimal;
  /** The delivery zone's fee; zero for pickup, counter and dine-in orders. */
  deliveryFee: Prisma.Decimal;
  /** What came off the bill; omitted or null means nothing did. */
  discountAmount?: Prisma.Decimal | null;
};

/**
 * What the guest owes: the food, plus the delivery fee, less the discount.
 * This is the only place that sum is written.
 */
export function orderTotal(bill: OrderBill): Prisma.Decimal {
  const discount = bill.discountAmount ?? new Prisma.Decimal(0);
  return new Prisma.Decimal(bill.subtotal).add(bill.deliveryFee).sub(discount);
}

/**
 * What a discount is worth on this bill. A percentage comes off the food only,
 * never the delivery fee: the courier is paid for the trip whatever the guest
 * was given off. A fixed amount is taken as it is.
 */
export function discountAmountFor(
  kind: string,
  value: Prisma.Decimal,
  subtotal: Prisma.Decimal,
): Prisma.Decimal {
  return kind === 'PERCENT' ? piastres((Number(subtotal) * Number(value)) / 100) : new Prisma.Decimal(value);
}
