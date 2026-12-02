/* global process, console, URL */
// Attaches an existing user to a restaurant with a staff role (test-only DB write).
// Usage: node add-member.mjs <restaurantId> <email> <role>
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../api/package.json', import.meta.url));
const { PrismaClient } = require('@prisma/client');

const [restaurantId, email, role] = process.argv.slice(2);
if (!restaurantId || !email || !role) { console.error('usage: node add-member.mjs <restaurantId> <email> <role>'); process.exit(1); }

const prisma = new PrismaClient();
try {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  await prisma.restaurantMember.create({ data: { restaurantId, userId: user.id, role } });
  console.log(`${email} -> ${role} of ${restaurantId}`);
} finally {
  await prisma.$disconnect();
}
