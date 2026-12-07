import { Prisma } from '@prisma/client';

/**
 * The restaurant timeline's system side.
 *
 * A plain function rather than a service so that any path that already holds a
 * Prisma client can write an event without new module wiring - the lifecycle
 * sweep and the Paymob webhook both run outside the admin console but both see
 * things the owner would otherwise hear about as a complaint.
 *
 * Shape: the same AdminAuditLog table the console's own actions use, with
 * source = "system", adminId = null, targetType = "restaurant" and the
 * restaurant's id as targetId. One timeline per restaurant, two sources.
 */
type LogClient = Pick<Prisma.TransactionClient, 'adminAuditLog'>;

export async function writeSystemEvent(
  client: LogClient,
  action: string,
  restaurantId: string,
  metadata?: Prisma.InputJsonValue,
): Promise<void> {
  await client.adminAuditLog.create({
    data: {
      source: 'system',
      adminId: null,
      action,
      targetType: 'restaurant',
      targetId: restaurantId,
      metadata: metadata ?? Prisma.JsonNull,
    },
  });
}
