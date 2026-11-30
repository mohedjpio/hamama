import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '**/uploads/**',
      '**/generated/**',
      'apps/web/e2e/videos/**',
      'apps/web/e2e/screenshots/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/api/src/**/*.ts', 'apps/api/test/**/*.ts'],
    languageOptions: {
      globals: { process: 'readonly', Buffer: 'readonly', console: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', URL: 'readonly', fetch: 'readonly' },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-console': 'off',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { window: 'readonly', document: 'readonly', console: 'readonly', fetch: 'readonly', URL: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', requestAnimationFrame: 'readonly', navigator: 'readonly', alert: 'readonly', HTMLElement: 'readonly', HTMLInputElement: 'readonly', HTMLFormElement: 'readonly', FormData: 'readonly', Event: 'readonly', CustomEvent: 'readonly', IntersectionObserver: 'readonly', MutationObserver: 'readonly', matchMedia: 'readonly', AbortController: 'readonly', WebSocket: 'readonly', Image: 'readonly' },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', ignoreRestSiblings: true }],
      'no-console': 'off',
    },
  },
  {
    files: ['scripts/**/*.mjs', '*.mjs', 'apps/**/jest.config.js', 'apps/web/next.config.mjs', 'test/load/**/*.js', 'load/**/*.js', 'load/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly', Buffer: 'readonly', console: 'readonly', URL: 'readonly', fetch: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
        __dirname: 'readonly', __filename: 'readonly', module: 'writable', require: 'readonly', exports: 'writable',
        // playwright page.evaluate bodies run in the browser
        window: 'readonly', document: 'readonly', navigator: 'readonly', getComputedStyle: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly',
        // k6 load scripts
        __ENV: 'readonly', __ITER: 'readonly', __VU: 'readonly',
      },
    },
  },
);
