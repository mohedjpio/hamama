import { Prisma } from '@prisma/client';

/**
 * A table order owes nothing once the money is in: collected at a till, or paid
 * online. Paymob is mock-only today, so an ONLINE order marked PAID counts as
 * settled - and it can never be collected at a till, because collect is cash
 * only. When real online payments land, this is the one place to change.
 */
export const owesNothingWhere: Prisma.OrderWhereInput = {
  OR: [{ collectedAt: { not: null } }, { paymentMethod: 'ONLINE', paymentStatus: 'PAID' }],
};

/** The same rule for an order already read into memory. */
export const owesNothing = (o: {
  collectedAt: Date | null;
  paymentMethod: string;
  paymentStatus: string;
}) => o.collectedAt !== null || (o.paymentMethod === 'ONLINE' && o.paymentStatus === 'PAID');
