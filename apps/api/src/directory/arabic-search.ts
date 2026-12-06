/**
 * Arabic search, shared by the directory endpoint and its tests.
 *
 * The database side is `hamama_norm(text)` (see the public_directory migration);
 * this is the same normalization in TypeScript, used to turn what the guest
 * typed into the handful of spellings that should also match. The two must
 * agree: if you change one, change the other, or the index stops answering.
 */

const TASHKEEL = /[\u064B-\u0652\u0670\u06D6-\u06ED\u0640]/g;

export function normalizeArabic(input: string): string {
  return input
    .toLowerCase()
    .replace(TASHKEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/(^|\s)ال/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Words people use for the same dish. Keys and values are already normalized,
 * so the map only has to hold the stems that normalization cannot join.
 */
const SYNONYMS: Record<string, string[]> = {
  'فراخ': ['دجاج', 'دجاجه'],
  'دجاج': ['فراخ'],
  'جبن': ['جبنه'],
  'جبنه': ['جبن'],
  'ساندوتش': ['ساندويش', 'سندوتش'],
  'ساندويش': ['ساندوتش', 'سندوتش'],
  'سندوتش': ['ساندوتش', 'ساندويش'],
  'برجر': ['برغر'],
  'برغر': ['برجر'],
  'مكرونه': ['معكرونه'],
  'معكرونه': ['مكرونه'],
  'بطاطس': ['بطاطا'],
  'بطاطا': ['بطاطس'],
  'بيتزا': ['بيتزه'],
  'بيتزه': ['بيتزا'],
};

/** A word written with a trailing ا is often written with a trailing ه, and back. */
function finalLetterVariants(word: string): string[] {
  if (word.endsWith('ا')) return [word.slice(0, -1) + 'ه'];
  if (word.endsWith('ه')) return [word.slice(0, -1) + 'ا'];
  return [];
}

/**
 * Every spelling worth trying for a query: the normalized phrase, the same
 * phrase with the last letter swapped, and the same phrase with each word
 * replaced by its synonyms. Bounded so a long query cannot explode.
 */
export function searchVariants(query: string): string[] {
  const base = normalizeArabic(query);
  if (!base) return [];
  const out = new Set<string>([base, ...finalLetterVariants(base)]);
  const words = base.split(' ');
  for (let i = 0; i < words.length; i++) {
    const alternatives = [...SYNONYMS[words[i]] ?? [], ...finalLetterVariants(words[i])];
    for (const alt of alternatives) {
      const swapped = [...words];
      swapped[i] = alt;
      out.add(swapped.join(' '));
      if (out.size >= 24) return [...out];
    }
  }
  return [...out];
}
