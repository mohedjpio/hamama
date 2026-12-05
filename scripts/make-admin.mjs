import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

// Grants the platform superadmin role to an account. The password is never a
// built-in default: pass --password (or ADMIN_PASSWORD), or one is generated
// and printed once. Usage:
//   node scripts/make-admin.mjs --email you@your-domain.com            # generated password
//   node scripts/make-admin.mjs --email you@your-domain.com --password '...'
const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

const email = arg('email') ?? process.env.ADMIN_EMAIL ?? 'admin@menusaas.local';
let password = arg('password') ?? process.env.ADMIN_PASSWORD ?? '';
const WELL_KNOWN = new Set(['password123', 'password', 'admin', 'admin123', 'changeme', 'menusaas']);
const generated = password === '';
if (generated) {
  password = randomBytes(18).toString('base64url');
} else if (password.length < 12 || WELL_KNOWN.has(password.toLowerCase())) {
  console.error('Refusing: --password must be at least 12 characters and must not be a well-known default.');
  process.exit(1);
}

const prisma = new PrismaClient();
// register through the API to get proper password hashing
const reg = await fetch('http://localhost:3001/api/v1/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password, name: 'Platform Admin' }) });
if (reg.ok) {
  if (generated) console.log(`password for ${email} (shown once, store it now): ${password}`);
} else if (reg.status === 409) {
  console.log(`${email} already exists; its password was not changed.`);
} else {
  console.error('register failed:', reg.status, await reg.text());
  await prisma.$disconnect();
  process.exit(1);
}
const user = await prisma.user.findUnique({ where: { email } });
if (!user) {
  console.error(`no user row for ${email}; nothing granted`);
  await prisma.$disconnect();
  process.exit(1);
}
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
