/* global process, console, URL */
// Test-only DB write: mark an order as paid online (no money to collect).
// Usage: node set-paid.mjs <orderId>
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');
const [orderId] = process.argv.slice(2);
if (!orderId) { console.error('usage: node set-paid.mjs <orderId>'); process.exit(1); }
const prisma = new PrismaClient();
try {
  await prisma.order.update({ where: { id: orderId }, data: { paymentMethod: 'ONLINE', paymentStatus: 'PAID', paidAt: new Date() } });
  console.log(`order ${orderId} -> paid online`);
} finally { await prisma.$disconnect(); }
