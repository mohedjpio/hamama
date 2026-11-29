// Typed, validated environment configuration. Boot fails fast on bad config.
export interface AppConfig {
  nodeEnv: string;
  port: number;
  prefix: string;
  databaseUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  bcryptRounds: number;
}

/** Placeholder values shipped in .env.example; never valid at runtime. */
const PLACEHOLDER_SECRETS = new Set([
  'change-me-access-secret-32-bytes-minimum',
  'change-me-refresh-secret-32-bytes-minimum',
]);

/**
 * Aggregated startup validation: collects EVERY problem and reports them in
 * one message so a deploy surfaces all missing/invalid vars at once instead
 * of failing one restart at a time. Required vars fail fast; optional
 * integrations (Paymob, Twilio, Resend, Cloudinary, Redis) are never
 * validated here — they degrade to feature-off by design.
 */
export function validateEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  const has = (name: string) => Boolean(env[name] && env[name]!.trim() !== '');
  const isProd = (env.NODE_ENV ?? 'development') === 'production';

  for (const name of ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if (!has(name)) problems.push(`${name} is required but missing or empty`);
  }
  const access = env.JWT_ACCESS_SECRET ?? '';
  const refresh = env.JWT_REFRESH_SECRET ?? '';
  if (has('JWT_ACCESS_SECRET') && access.length < 32) {
    problems.push('JWT_ACCESS_SECRET must be at least 32 characters');
  }
  if (has('JWT_REFRESH_SECRET') && refresh.length < 32) {
    problems.push('JWT_REFRESH_SECRET must be at least 32 characters');
  }
  if (PLACEHOLDER_SECRETS.has(access) || PLACEHOLDER_SECRETS.has(refresh)) {
    problems.push('JWT secrets still hold the .env.example placeholder values; generate real ones (openssl rand -hex 32)');
  }
  if (access && refresh && access === refresh) {
    problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
  }
  for (const name of ['ACCESS_TOKEN_TTL_SECONDS', 'REFRESH_TOKEN_TTL_DAYS', 'BCRYPT_ROUNDS', 'API_PORT']) {
    if (has(name) && Number.isNaN(Number.parseInt(env[name]!, 10))) {
      problems.push(`${name} must be an integer, got "${env[name]}"`);
    }
  }

  if (isProd) {
    // RLS: the runtime role must exist and must not be the superuser/migration
    // connection, and the migration default password must be changed.
    if (!has('APP_DATABASE_URL')) {
      problems.push('APP_DATABASE_URL is required in production (RLS app role menusaas_app); without it the app would connect as the migration role and bypass row-level security');
    } else if (env.APP_DATABASE_URL === env.DATABASE_URL) {
      problems.push('APP_DATABASE_URL must differ from DATABASE_URL: DATABASE_URL is the migration/owner connection, APP_DATABASE_URL the RLS-enforced runtime role');
    } else if (env.APP_DATABASE_URL!.includes(':menusaas_app@')) {
      problems.push('APP_DATABASE_URL still uses the migration default password for menusaas_app; run scripts/set-app-role-password.mjs and use the new password');
    }
    if (!has('CORS_ORIGINS')) {
      problems.push('CORS_ORIGINS is required in production (comma-separated web origins); refusing to boot with a reflect-any-origin policy');
    }
    if (!has('WEB_BASE_URL')) {
      problems.push('WEB_BASE_URL is required in production (links inside transactional emails)');
    }
  }
  return problems;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return v;
}

export function loadConfig(): AppConfig {
  const problems = validateEnv();
  if (problems.length > 0) {
    throw new Error(
      `Invalid environment configuration (${problems.length} problem(s)):\n  - ${problems.join('\n  - ')}`,
    );
  }
  const jwtAccessSecret = required('JWT_ACCESS_SECRET');
  const jwtRefreshSecret = required('JWT_REFRESH_SECRET');
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: parseInt(process.env.API_PORT ?? '3001', 10),
    prefix: process.env.API_PREFIX ?? 'api/v1',
    databaseUrl: required('DATABASE_URL'),
    jwtAccessSecret,
    jwtRefreshSecret,
    accessTokenTtlSeconds: parseInt(process.env.ACCESS_TOKEN_TTL_SECONDS ?? '900', 10),
    refreshTokenTtlDays: parseInt(process.env.REFRESH_TOKEN_TTL_DAYS ?? '30', 10),
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS ?? '10', 10),
  };
}

export const APP_CONFIG = 'APP_CONFIG';
