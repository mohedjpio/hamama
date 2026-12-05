// Logical restore: replaces the data in the target DB with a backup file.
// Usage: node scripts/restore.mjs <DATABASE_URL> <in.json>
//
// Order of operations is the point of this script, because a restore that wipes
// the target and then dies halfway is worse than no restore at all:
//   1. read and check the dump, and work out the load plan, BEFORE touching the
//      target; a dump that cannot be loaded is refused with the target intact
//   2. load inside ONE transaction, in foreign-key dependency order computed
//      from the live schema (not hardcoded, so a table added later cannot
//      silently break the order)
//   3. compare per-table row counts against the dump before committing, so a
//      short or damaged dump rolls back instead of leaving a half-empty DB
//   4. move each table's id sequence past the restored rows, or the first insert
//      after a restore collides with an id the dump already used
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';

const [, , databaseUrl, input] = process.argv;
if (!databaseUrl || !input) {
  console.error('usage: node scripts/restore.mjs <DATABASE_URL> <in.json>');
  process.exit(2);
}

function refuse(message) {
  console.error(`[restore] FAILED: ${message}`);
  process.exit(1);
}

/** Prisma wraps the database's own words in a multi-line banner; keep the useful line. */
function brief(message) {
  const raw = /Raw query failed\.[^\n]*/.exec(message);
  const text = (raw ? raw[0] : message).replace(/\s+/g, ' ').trim();
  return text.length > 400 ? `${text.slice(0, 400)}...` : text;
}

// ---- 1. The dump, checked before the target is touched --------------------
let dump;
try {
  dump = JSON.parse(readFileSync(input, 'utf8'));
} catch (e) {
  refuse(`cannot read ${input} as JSON: ${e.message}`);
}
if (!dump || typeof dump.tables !== 'object' || dump.tables === null || Array.isArray(dump.tables)) {
  refuse(`${input} has no "tables" object: it was not written by scripts/backup.mjs`);
}
const dumpedTables = Object.keys(dump.tables);
if (dumpedTables.length === 0) refuse(`${input} contains no tables`);
for (const t of dumpedTables) {
  if (!Array.isArray(dump.tables[t])) refuse(`${input}: table "${t}" is not an array of rows`);
  for (const row of dump.tables[t]) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      refuse(`${input}: table "${t}" contains a row that is not an object`);
    }
  }
}
const dumpCounts = Object.fromEntries(dumpedTables.map((t) => [t, dump.tables[t].length]));
const dumpRows = Object.values(dumpCounts).reduce((a, b) => a + b, 0);

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });

try {
  // ---- 2. The target's shape, and the load plan ---------------------------
  const liveTables = new Set(
    (await prisma.$queryRawUnsafe(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    )).map((r) => r.tablename),
  );
  const missing = dumpedTables.filter((t) => !liveTables.has(t));
  if (missing.length) {
    refuse(
      `the target database has no table(s) ${missing.join(', ')}: run migrations on it first ` +
        '(npx prisma migrate deploy). Nothing was changed.',
    );
  }

  const columnsByTable = new Map();
  for (const t of dumpedTables) {
    const cols = await prisma.$queryRawUnsafe(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = $1`,
      t,
    );
    columnsByTable.set(t, new Set(cols.map((c) => c.column_name)));
  }
  for (const t of dumpedTables) {
    const cols = columnsByTable.get(t);
    const unknown = new Set();
    for (const row of dump.tables[t]) {
      for (const key of Object.keys(row)) if (!cols.has(key)) unknown.add(key);
    }
    if (unknown.size) {
      refuse(
        `table "${t}" in the dump has column(s) the target does not: ${[...unknown].join(', ')}. ` +
          'The dump is from a different schema version. Nothing was changed.',
      );
    }
  }

  // Foreign keys between dumped tables, straight from the catalog.
  const edges = await prisma.$queryRawUnsafe(
    `SELECT child.relname AS child, parent.relname AS parent
       FROM pg_constraint c
       JOIN pg_class child ON child.oid = c.conrelid
       JOIN pg_class parent ON parent.oid = c.confrelid
       JOIN pg_namespace n ON n.oid = child.relnamespace
      WHERE c.contype = 'f' AND n.nspname = 'public' AND c.conrelid <> c.confrelid`,
  );
  const parents = new Map(dumpedTables.map((t) => [t, new Set()])); // table -> tables it depends on
  const children = new Map(dumpedTables.map((t) => [t, new Set()]));
  for (const { child, parent } of edges) {
    if (!parents.has(child) || !parents.has(parent)) continue;
    parents.get(child).add(parent);
    children.get(parent).add(child);
  }
  // Kahn's algorithm: a table is loadable once everything it references is loaded.
  const order = [];
  const pending = new Map(dumpedTables.map((t) => [t, parents.get(t).size]));
  const ready = dumpedTables.filter((t) => pending.get(t) === 0).sort();
  while (ready.length) {
    const t = ready.shift();
    order.push(t);
    for (const c of [...children.get(t)].sort()) {
      pending.set(c, pending.get(c) - 1);
      if (pending.get(c) === 0) ready.push(c);
    }
    ready.sort();
  }
  if (order.length !== dumpedTables.length) {
    const stuck = dumpedTables.filter((t) => !order.includes(t));
    refuse(
      `the schema has a foreign-key cycle among ${stuck.join(', ')}, so there is no order that ` +
        'loads it with foreign keys enforced. Nothing was changed.',
    );
  }

  // ---- 3. The load: one transaction, dependency order, verified ----------
  const started = Date.now();
  await prisma.$transaction(
    async (tx) => {
      // Children first, so foreign keys stay satisfied while emptying.
      for (const t of [...order].reverse()) {
        try {
          await tx.$executeRawUnsafe(`DELETE FROM "${t}"`);
        } catch (e) {
          throw new Error(`clearing "${t}" failed: ${brief(e.message)}`);
        }
      }
      for (const t of order) {
        const rows = dump.tables[t];
        if (rows.length === 0) continue;
        try {
          await tx.$queryRawUnsafe(
            `INSERT INTO "${t}" SELECT * FROM jsonb_populate_recordset(NULL::"${t}", $1::jsonb)`,
            JSON.stringify(rows),
          );
        } catch (e) {
          throw new Error(`loading "${t}" (${rows.length} row(s)) failed: ${brief(e.message)}`);
        }
      }
      for (const t of order) {
        const [{ count }] = await tx.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "${t}"`);
        if (count !== dumpCounts[t]) {
          throw new Error(`row count mismatch in "${t}": the dump has ${dumpCounts[t]}, the target now has ${count}`);
        }
      }
      // Ids were inserted explicitly, so each sequence still points where the
      // target's old data left it. Move it past the restored rows.
      const sequences = await tx.$queryRawUnsafe(
        `SELECT c.relname AS tbl, a.attname AS col,
                pg_get_serial_sequence(quote_ident(c.relname), a.attname) AS seq
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
          WHERE n.nspname = 'public' AND c.relkind = 'r'
            AND pg_get_serial_sequence(quote_ident(c.relname), a.attname) IS NOT NULL`,
      );
      for (const { tbl, col, seq } of sequences) {
        if (!dumpCounts[tbl]) continue; // not part of this restore
        await tx.$executeRawUnsafe(
          `SELECT setval($1::regclass, COALESCE((SELECT max("${col}") FROM "${tbl}"), 0) + 1, false)`,
          seq,
        );
      }
    },
    { timeout: 300_000, maxWait: 30_000 },
  );

  console.log(
    JSON.stringify({
      restored: dumpedTables.length,
      rows: dumpRows,
      seconds: Number(((Date.now() - started) / 1000).toFixed(2)),
      order,
    }),
  );
} catch (e) {
  // The transaction rolled back: the target is as it was before this run.
  console.error(`[restore] FAILED, target left unchanged: ${brief(e.message)}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
