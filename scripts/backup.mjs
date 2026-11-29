// Logical backup: dumps every public table to one JSON file.
// Usage: node scripts/backup.mjs <DATABASE_URL> <out.json>
// Run from apps/api so @prisma/client resolves. pg_dump is preferred in
// production (DEPLOYMENT.md); this script exists for environments without it.
import { PrismaClient } from '@prisma/client';

const [, , databaseUrl, out] = process.argv;
if (!databaseUrl || !out) { console.error('usage: node scripts/backup.mjs <DATABASE_URL> <out.json>'); process.exit(2); }
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const tables = await prisma.$queryRawUnsafe(
  `SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations' ORDER BY tablename`);
const dump = { createdAt: new Date().toISOString(), tables: {} };
for (const { tablename } of tables) {
  dump.tables[tablename] = await prisma.$queryRawUnsafe(`SELECT * FROM "${tablename}"`);
}
const { writeFileSync } = await import('node:fs');
writeFileSync(out, JSON.stringify(dump));
const counts = Object.fromEntries(Object.entries(dump.tables).map(([t, r]) => [t, r.length]));
console.log(JSON.stringify({ out, tables: Object.keys(counts).length, rows: Object.values(counts).reduce((a, b) => a + b, 0) }));
await prisma.$disconnect();
