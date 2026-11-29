// Logical restore: replaces all data in the target DB with a backup file.
// Usage: node scripts/restore.mjs <DATABASE_URL> <in.json>
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';

const [, , databaseUrl, input] = process.argv;
if (!databaseUrl || !input) { console.error('usage: node scripts/restore.mjs <DATABASE_URL> <in.json>'); process.exit(2); }
const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const dump = JSON.parse(readFileSync(input, 'utf8'));
await prisma.$executeRawUnsafe(`SET session_replication_role = 'replica'`); // suspend FK triggers during load
for (const [table, rows] of Object.entries(dump.tables)) {
  await prisma.$executeRawUnsafe(`DELETE FROM "${table}"`);
  if (rows.length === 0) continue;
  await prisma.$queryRawUnsafe(
    `INSERT INTO "${table}" SELECT * FROM jsonb_populate_recordset(NULL::"${table}", $1::jsonb)`,
    JSON.stringify(rows));
}
await prisma.$executeRawUnsafe(`SET session_replication_role = 'origin'`);
console.log(JSON.stringify({ restored: Object.keys(dump.tables).length }));
await prisma.$disconnect();
