// Starts a local embedded PostgreSQL for dev/test (no docker needed).
// Binaries are downloaded once into node_modules/.cache/embedded-postgres.
// Data dir: .embedded-postgres/data  Port: 5433
import EmbeddedPostgres from 'embedded-postgres';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dataDir = path.join(root, '.embedded-postgres', 'data');
mkdirSync(dataDir, { recursive: true });

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port: 5433,
  persistent: true,
});

await pg.initialise();
await pg.start();
try {
  await pg.createDatabase('menusaas');
} catch (e) {
  if (!String(e).includes('already exists')) throw e;
}
console.log('PostgreSQL ready on 127.0.0.1:5433, database "menusaas"');
console.log('DATABASE_URL=postgresql://postgres:postgres@localhost:5433/menusaas');
// Keep the process alive; Ctrl+C stops the server.
process.on('SIGINT', async () => { await pg.stop(); process.exit(0); });
process.on('SIGTERM', async () => { await pg.stop(); process.exit(0); });
