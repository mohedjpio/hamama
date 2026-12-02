/* global process, console, URL */
// Test-only DB write: set a restaurant's subscription status and period end (hours from now, may be negative).
// Usage: node set-sub.mjs <restaurantId> <status> <periodEndHoursFromNow>
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const [restaurantId, status, hours] = process.argv.slice(2);
if (!restaurantId || !status) { console.error('usage: node set-sub.mjs <restaurantId> <status> <hours>'); process.exit(1); }
const prisma = new PrismaClient();
try {
  const r = await prisma.subscription.updateMany({
    where: { restaurantId },
    data: { status, ...(hours !== undefined ? { currentPeriodEnd: new Date(Date.now() + Number(hours) * 3600_000) } : {}) },
  });
  console.log(`${restaurantId} -> ${status} (${r.count})`);
} finally { await prisma.$disconnect(); }
