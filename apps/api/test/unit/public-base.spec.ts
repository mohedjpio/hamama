import { resolvePublicBase } from '../../src/common/public-base';

const dev = (extra: Record<string, string> = {}) =>
  ({ NODE_ENV: 'development', ...extra } as NodeJS.ProcessEnv);
const prod = (extra: Record<string, string> = {}) =>
  ({ NODE_ENV: 'production', ...extra } as NodeJS.ProcessEnv);

describe('resolvePublicBase', () => {
  it('falls back to localhost in development so the dev flow keeps working', () => {
    expect(resolvePublicBase(dev())).toBe('http://localhost:3000');
  });

  it('uses the configured base in development and trims a trailing slash', () => {
    expect(resolvePublicBase(dev({ PUBLIC_WEB_BASE_URL: 'https://menu.hamama.app/' })))
      .toBe('https://menu.hamama.app');
  });

  it('production without PUBLIC_WEB_BASE_URL refuses instead of encoding localhost', () => {
    expect(() => resolvePublicBase(prod())).toThrow(/PUBLIC_WEB_BASE_URL/);
  });

  it.each([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://0.0.0.0:3000',
    'http://[::1]:3000',
    'https://menu.localhost',
  ])('production refuses the local host %s', (value) => {
    expect(() => resolvePublicBase(prod({ PUBLIC_WEB_BASE_URL: value }))).toThrow(/PUBLIC_WEB_BASE_URL/);
  });

  it('refuses a value that is not a URL', () => {
    expect(() => resolvePublicBase(prod({ PUBLIC_WEB_BASE_URL: 'menu.hamama.app' }))).toThrow(/PUBLIC_WEB_BASE_URL/);
  });

  it('production accepts a real base and returns it without a trailing slash', () => {
    expect(resolvePublicBase(prod({ PUBLIC_WEB_BASE_URL: 'https://menu.hamama.app/' })))
      .toBe('https://menu.hamama.app');
  });
});
