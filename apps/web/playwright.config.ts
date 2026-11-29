import { defineConfig } from '@playwright/test';

/**
 * Smoke tests run against the REAL stack: compiled NestJS API + next start.
 * Both servers are started by global-setup.ts. API_PORT 3101 / web 3100 to
 * avoid collisions.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  workers: 1,
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: 'http://localhost:3100' },
});
