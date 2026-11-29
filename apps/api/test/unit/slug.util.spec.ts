import { isReservedSlug, isValidSlug, slugify } from '../../src/restaurants/slug.util';

describe('slug.util', () => {
  it('slugifies names', () => {
    expect(slugify('Pizza Palace')).toBe('pizza-palace');
    expect(slugify('  Café  Déjà Vu  ')).toBe('cafe-deja-vu');
    expect(slugify('---weird---')).toBe('weird');
  });

  it('validates slug shape', () => {
    expect(isValidSlug('pizza-palace')).toBe(true);
    expect(isValidSlug('-bad')).toBe(false);
    expect(isValidSlug('bad-')).toBe(false);
    expect(isValidSlug('UPPER')).toBe(false);
    expect(isValidSlug('ab')).toBe(false);
  });

  it('blocks reserved words', () => {
    expect(isReservedSlug('admin')).toBe(true);
    expect(isReservedSlug('api')).toBe(true);
    expect(isReservedSlug('pizza-palace')).toBe(false);
  });
});
