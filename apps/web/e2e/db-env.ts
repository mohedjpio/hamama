import { readFileSync } from 'node:fs';

/** Where global-setup records the database the API under test was started with. */
export const API_DB_MARKER = '/tmp/pw-api-db';

/**
 * The database the e2e helper scripts must read.
 *
 * The specs shell out to small node scripts that read the database directly
 * (upgrade a plan, add a member, look up a user). Each spec used to build that
 * script's environment with its own hardcoded dev URL, so a run with
 * DATABASE_URL pointing somewhere else had the API writing one database while
 * the scripts read another - and it surfaced as "no subscription for
 * restaurant X", which reads like a product bug rather than a harness one.
 *
 * This refuses to guess: the URL must be set, and it must be the one the API
 * under test was actually started with.
 */
export function dbEnv(): NodeJS.ProcessEnv {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set, so the e2e helper scripts have no database to read.\n' +
      'Set it to the database the API under test uses; e2e/global-setup.ts starts the API from the same variable.',
    );
  }
  let apiUrl: string | undefined;
  try {
    apiUrl = readFileSync(API_DB_MARKER, 'utf8').trim();
  } catch {
    apiUrl = undefined;
  }
  if (apiUrl && apiUrl !== url) {
    throw new Error(
      `e2e database mismatch: the API under test was started with\n  ${apiUrl}\n` +
      `but the specs read\n  ${url}\n` +
      'Both must be the same database, or the helper scripts report rows that do exist as missing.',
    );
  }
  return { ...process.env, DATABASE_URL: url };
}

/**
 * Connection settings for the specs that open their own pg Client, taken from
 * the same DATABASE_URL (and the same marker check) as the helper scripts.
 */
export function pgConfig(): { host: string; port: number; user: string; password: string; database: string } {
  const u = new URL(dbEnv().DATABASE_URL as string);
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
  };
}
