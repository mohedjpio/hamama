import { randomBytes } from 'node:crypto';

const RESERVED = new Set([
  'www', 'api', 'admin', 'app', 'm', 'menu', 'support', 'help', 'blog',
  'mail', 'dashboard', 'login', 'register', 'auth', 'billing', 'status',
]);

// Arabic -> latin transliteration for slugs (common letters; not linguistic
// perfection, just stable readable slugs for Arabic-first restaurants).
const AR_MAP: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'e', 'آ': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'g', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'z', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a',
  'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ه': 'h', 'ة': 'a', 'و': 'w', 'ؤ': 'o', 'ي': 'y', 'ى': 'a', 'ئ': 'e',
  'ء': '', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

export function slugify(name: string): string {
  const transliterated = Array.from(name)
    .map((ch) => AR_MAP[ch] ?? ch)
    .join('');
  return transliterated
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
}

/**
 * A slug guaranteed valid and non-reserved: transliterated name when usable,
 * otherwise a random suffix. Uniqueness against the DB is the caller's job.
 */
export function deriveSlug(name: string): string {
  let base = slugify(name);
  if (base.length < 3) {
    base = `restaurant-${randomBytes(3).toString('hex')}`;
  }
  if (isReservedSlug(base)) {
    base = `${base}-shop`;
  }
  return base;
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED.has(slug);
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug);
}
