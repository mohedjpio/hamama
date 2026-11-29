process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5433/menusaas';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET ?? 'test-access-secret-0123456789abcdef0123456789';
process.env.JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET ?? 'test-refresh-secret-0123456789abcdef012345678';
process.env.API_PREFIX = 'api/v1';
process.env.BCRYPT_ROUNDS = '4'; // fast hashing in tests only

process.env.PAYMOB_API_KEY = 'test-paymob-api-key';
process.env.PAYMOB_PUBLIC_KEY = 'test-paymob-public-key';
process.env.PAYMOB_HMAC_SECRET = 'test-paymob-hmac-secret';
process.env.PAYMOB_INTEGRATION_ID = '12345';
process.env.UPLOAD_DIR = process.env.UPLOAD_DIR ?? `${process.env.TMPDIR ?? '/tmp'}/menusaas-test-uploads`;
