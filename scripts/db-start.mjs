// Starts a local embedded PostgreSQL for dev/test (no docker needed).
// Binaries are downloaded once into node_modules/.cache/embedded-postgres.
// Data dir: .embedded-postgres/data  Port: 5433
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Overridable so a second, fresh instance can boot for deployment checks.
const port = Number.parseInt(process.env.PGPORT ?? '5433', 10);
const dataDir = process.env.PGDATA ?? path.join(root, '.embedded-postgres', 'data');
const dbName = process.env.PGDATABASE ?? 'menusaas';
mkdirSync(dataDir, { recursive: true });

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port,
  persistent: true,
});

// initdb only on first use; an initialized data dir just starts.
if (!existsSync(path.join(dataDir, 'PG_VERSION'))) {
  await pg.initialise();
}
await pg.start();
try {
  await pg.createDatabase(dbName);
} catch (e) {
  if (!String(e).includes('already exists')) throw e;
}
console.log(`PostgreSQL ready on 127.0.0.1:${port}, database "${dbName}"`);
console.log(`DATABASE_URL=postgresql://postgres:postgres@localhost:${port}/${dbName}`);
// Keep the process alive; Ctrl+C stops the server.
process.on('SIGINT', async () => { await pg.stop(); process.exit(0); });
process.on('SIGTERM', async () => { await pg.stop(); process.exit(0); });
