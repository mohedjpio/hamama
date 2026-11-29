import { PrismaService } from '../prisma/prisma.service';
import { StorageDriver } from './storage.driver';

/** Forget an asset row and best-effort delete the stored file. */
export async function releaseAsset(
  prisma: PrismaService,
  storage: StorageDriver,
  restaurantId: string,
  url: string,
): Promise<void> {
  const deleted = await prisma.client.mediaAsset.deleteMany({ where: { restaurantId, url } });
  if (deleted.count === 0) return;
  if (storage.remove) await storage.remove(url).catch(() => undefined);
}
