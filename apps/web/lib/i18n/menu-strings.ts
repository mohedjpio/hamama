// Public-menu strings without importing any language catalog. The server picks
// only the menu/order keys for ONE language (with the Arabic fallback already
// resolved) and passes them down, so the customer's bundle carries no other
// language and no unrelated dashboard strings.
import { lookup } from './core';

export type MenuStrings = Record<string, string>;

const flat = (node: unknown, prefix: string, out: MenuStrings) => {
  if (typeof node === 'string') { out[prefix] = node; return; }
  if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) flat(v, `${prefix}.${k}`, out);
};

/** Keys the public menu, cart and order tracking use. */
export function pickMenuStrings(catalog: Record<string, unknown>): MenuStrings {
  const out: MenuStrings = {};
  flat(catalog.menu, 'menu', out);
  flat(catalog.order, 'order', out);
  const m = lookup(catalog, 'orders.minutesAgo');
  if (m !== undefined) out['orders.minutesAgo'] = m;
  return out;
}

const registry: Record<string, MenuStrings> = {};

export function registerMenuStrings(lang: string, strings: MenuStrings) {
  registry[lang] = strings;
}

/** Lookup with the same contract as translate(): language, then Arabic, then the key. */
export function menuT(lang: string, key: string): string {
  const l = lang === 'fr' ? 'fr' : lang === 'en' ? 'en' : 'ar';
  return registry[l]?.[key] ?? registry.ar?.[key] ?? key;
}
