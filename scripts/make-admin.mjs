import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const email = 'admin@menusaas.local';
// register through the API to get proper password hashing
const reg = await fetch('http://localhost:3001/api/v1/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password: 'password123', name: 'Platform Admin' }) });
if (!reg.ok && reg.status !== 409) console.log('register:', reg.status, await reg.text());
const user = await prisma.user.findUnique({ where: { email } });
const role = await prisma.platformRole.upsert({
  where: { name: 'superadmin' }, update: {},
  create: { name: 'superadmin', permissions: { create: [
    { action: 'restaurants.read' }, { action: 'restaurants.suspend' }, { action: 'users.read' },
    { action: 'coupons.manage' }, { action: 'audit.read' }, { action: 'admins.manage' }, { action: 'plans.read' },
  ] } },
});
await prisma.platformAdmin.upsert({
  where: { userId: user.id }, update: { roleId: role.id },
  create: { userId: user.id, roleId: role.id },
});
console.log('platform admin ready:', email);
await prisma.$disconnect();
