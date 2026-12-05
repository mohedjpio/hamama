import { validateEnv } from '../../src/config';

const devBase: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/menusaas',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

const prodBase: NodeJS.ProcessEnv = {
  ...devBase,
  NODE_ENV: 'production',
  APP_DATABASE_URL: 'postgresql://menusaas_app:S3cure-App-Pass@db.internal:5432/menusaas',
  CORS_ORIGINS: 'https://app.example.com',
  WEB_BASE_URL: 'https://app.example.com',
  PUBLIC_WEB_BASE_URL: 'https://menu.hamama.app',
  RESEND_API_KEY: 're_live_key',
  MAIL_FROM: 'MenuSaaS <no-reply@hamama.app>',
};

describe('validateEnv', () => {
  it('passes with a minimal valid dev config', () => {
    expect(validateEnv(devBase)).toEqual([]);
  });

  it('lists ALL missing required vars in one result, not one at a time', () => {
    const problems = validateEnv({ NODE_ENV: 'development' });
    expect(problems.some((p) => p.includes('DATABASE_URL'))).toBe(true);
    expect(problems.some((p) => p.includes('JWT_ACCESS_SECRET'))).toBe(true);
    expect(problems.some((p) => p.includes('JWT_REFRESH_SECRET'))).toBe(true);
    expect(problems.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects short secrets, identical secrets, and .env.example placeholders', () => {
    expect(validateEnv({ ...devBase, JWT_ACCESS_SECRET: 'short' }).join())
      .toContain('JWT_ACCESS_SECRET must be at least 32 characters');
    expect(validateEnv({ ...devBase, JWT_REFRESH_SECRET: 'a'.repeat(32) }).join())
      .toContain('must differ');
    expect(validateEnv({
      ...devBase,
      JWT_ACCESS_SECRET: 'change-me-access-secret-32-bytes-minimum',
    }).join()).toContain('placeholder');
  });

  it('rejects non-integer numeric vars', () => {
    expect(validateEnv({ ...devBase, API_PORT: 'abc' }).join())
      .toContain('API_PORT must be an integer');
  });

  it('passes with a complete production config', () => {
    expect(validateEnv(prodBase)).toEqual([]);
  });

  it('production without PUBLIC_WEB_BASE_URL fails (QR and printed links would point at localhost)', () => {
    const { PUBLIC_WEB_BASE_URL, ...rest } = prodBase;
    expect(validateEnv(rest).join()).toContain('PUBLIC_WEB_BASE_URL is required in production');
  });

  it('production rejects a localhost PUBLIC_WEB_BASE_URL', () => {
    expect(validateEnv({ ...prodBase, PUBLIC_WEB_BASE_URL: 'http://localhost:3000' }).join())
      .toContain('PUBLIC_WEB_BASE_URL must not point at localhost');
    expect(validateEnv({ ...prodBase, PUBLIC_WEB_BASE_URL: 'http://127.0.0.1:3000' }).join())
      .toContain('PUBLIC_WEB_BASE_URL must not point at localhost');
  });

  it('production without APP_DATABASE_URL fails (would bypass RLS)', () => {
    const { APP_DATABASE_URL, ...rest } = prodBase;
    expect(validateEnv(rest).join()).toContain('APP_DATABASE_URL is required in production');
  });

  it('production rejects APP_DATABASE_URL identical to DATABASE_URL', () => {
    expect(validateEnv({ ...prodBase, APP_DATABASE_URL: prodBase.DATABASE_URL }).join())
      .toContain('must differ from DATABASE_URL');
  });

  it('production rejects the migration default app-role password', () => {
    expect(validateEnv({
      ...prodBase,
      APP_DATABASE_URL: 'postgresql://menusaas_app:menusaas_app@db.internal:5432/menusaas',
    }).join()).toContain('migration default password');
  });

  it('production requires CORS_ORIGINS and WEB_BASE_URL', () => {
    const { CORS_ORIGINS, WEB_BASE_URL, ...rest } = prodBase;
    const problems = validateEnv(rest).join();
    expect(problems).toContain('CORS_ORIGINS is required in production');
    expect(problems).toContain('WEB_BASE_URL is required in production');
  });

  it('production requires a working mailer: RESEND_API_KEY and a real MAIL_FROM', () => {
    const { RESEND_API_KEY, ...noKey } = prodBase;
    expect(validateEnv(noKey).join()).toContain('RESEND_API_KEY is required in production');
    const { MAIL_FROM, ...noFrom } = prodBase;
    expect(validateEnv(noFrom).join()).toContain('MAIL_FROM is required in production');
    expect(validateEnv({ ...prodBase, MAIL_FROM: 'MenuSaaS <onboarding@resend.dev>' }).join())
      .toContain('MAIL_FROM still holds a placeholder or shared test sender');
    expect(validateEnv({ ...prodBase, MAIL_FROM: 'MenuSaaS <no-reply@your-domain.com>' }).join())
      .toContain('MAIL_FROM still holds a placeholder');
  });

  it('does not require the other optional integration keys (they degrade to feature-off)', () => {
    const problems = validateEnv(prodBase).join();
    for (const optional of ['PAYMOB', 'TWILIO', 'CLOUDINARY', 'REDIS']) {
      expect(problems).not.toContain(optional);
    }
  });
});
