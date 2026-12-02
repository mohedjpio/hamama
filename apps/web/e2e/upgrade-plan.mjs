/* global process, console, URL */
// Switches a restaurant's subscription to a plan (test-only DB write).
// Usage: node upgrade-plan.mjs <restaurantId> <planCode>
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const [restaurantId, planCode] = process.argv.slice(2);
if (!restaurantId || !planCode) { console.error('usage: node upgrade-plan.mjs <restaurantId> <planCode>'); process.exit(1); }

const prisma = new PrismaClient();
try {
  const plan = await prisma.plan.findUniqueOrThrow({ where: { code: planCode } });
  const updated = await prisma.subscription.updateMany({
    where: { restaurantId },
    data: { planId: plan.id, status: 'ACTIVE' },
  });
  if (updated.count === 0) throw new Error(`no subscription for restaurant ${restaurantId}`);
  console.log(`restaurant ${restaurantId} -> ${planCode}`);
} finally {
  await prisma.$disconnect();
}
