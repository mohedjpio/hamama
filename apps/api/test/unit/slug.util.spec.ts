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

describe('deriveSlug (Arabic-first)', () => {
  it('transliterates Arabic names', () => {
    const { deriveSlug } = require('../../src/restaurants/slug.util');
    const slug = deriveSlug('مطعم المتصفح');
    expect(slug).toMatch(/^[a-z0-9][a-z0-9-]*[a-z0-9]$/);
    expect(slug).toContain('mtam');
  });

  it('falls back to a random suffix when nothing transliterates', () => {
    const { deriveSlug } = require('../../src/restaurants/slug.util');
    expect(deriveSlug('!!!')).toMatch(/^restaurant-[0-9a-f]{6}$/);
  });

  it('escapes reserved slugs', () => {
    const { deriveSlug } = require('../../src/restaurants/slug.util');
    expect(deriveSlug('admin')).toBe('admin-shop');
  });
});
