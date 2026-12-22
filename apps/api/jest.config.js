/** @type {import('jest').Config} */
// ESM mode: Nest 12 (and file-type) ship ESM-only and use import.meta,
// which cannot be transpiled to CJS. Run jest with
// NODE_OPTIONS=--experimental-vm-modules (see package.json test scripts).
module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.jest.json', useESM: true }],
  },
  transformIgnorePatterns: ['node_modules/(?!(@nestjs|file-type|strtok3|peek-readable|uint8array-extras|token-types)/)'],
  testEnvironment: 'node',
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  globalSetup: '<rootDir>/test/jest-global-setup.ts',
  globalTeardown: '<rootDir>/test/jest-global-teardown.ts',
  testTimeout: 30000,
  maxWorkers: 1,
  // TEMPORARY stopgap: the suite finishes green but Jest never exits, because
  // something the test setup opens (redis client / prisma pool) is not closed.
  // Without this the CI job sits until the 6h timeout.
  // TODO: find the real open handle with --detectOpenHandles and delete forceExit.
  forceExit: true,
};
