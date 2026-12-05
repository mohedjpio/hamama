export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN' | 'COURIER';
export type Section =
  | 'overview' | 'orders' | 'pos' | 'history' | 'stats' | 'items'
  | 'shift' | 'shifts'
  | 'kitchen' | 'courier' | 'couriers' | 'menu' | 'analytics' | 'team' | 'billing' | 'printers'
  | 'tables' | 'discounts' | 'currencies';

/** Which dashboard sections each role may open. The API enforces the same rules; this only drives navigation. */
export const SECTIONS: Record<Role, Section[]> = {
  OWNER: ['overview', 'orders', 'pos', 'shift', 'history', 'stats', 'items', 'shifts', 'kitchen', 'couriers', 'menu', 'analytics', 'currencies', 'team', 'billing', 'printers', 'tables', 'discounts'],
  MANAGER: ['overview', 'orders', 'pos', 'shift', 'history', 'stats', 'items', 'shifts', 'kitchen', 'couriers', 'menu', 'analytics', 'currencies', 'team', 'printers', 'discounts'],
  CASHIER: ['orders', 'pos', 'shift', 'history', 'stats', 'items'],
  KITCHEN: ['kitchen'],
  COURIER: ['courier'],
};

export const HOME: Record<Role, Section> = { OWNER: 'overview', MANAGER: 'overview', CASHIER: 'orders', KITCHEN: 'kitchen', COURIER: 'courier' };

export function sectionOf(pathname: string): Section {
  if (pathname.endsWith('/overview')) return 'overview';
  if (pathname.endsWith('/pos')) return 'pos';
  // The shift log lives at /shifts and the cashier's own shift at /shift.
  if (pathname.endsWith('/shifts')) return 'shifts';
  if (pathname.endsWith('/shift')) return 'shift';
  // The cashier's report pages live under /orders, so they are matched first.
  if (pathname.endsWith('/orders/history')) return 'history';
  if (pathname.endsWith('/orders/stats')) return 'stats';
  if (pathname.endsWith('/orders/items')) return 'items';
  if (pathname.endsWith('/orders')) return 'orders';
  if (pathname.endsWith('/kitchen')) return 'kitchen';
  if (pathname.endsWith('/courier')) return 'courier';
  if (pathname.endsWith('/couriers')) return 'couriers';
  if (pathname.endsWith('/analytics')) return 'analytics';
  if (pathname.endsWith('/currencies')) return 'currencies';
  if (pathname.endsWith('/team')) return 'team';
  if (pathname.endsWith('/printers')) return 'printers';
  if (pathname.endsWith('/discounts')) return 'discounts';
  if (pathname.endsWith('/tables')) return 'tables';
  if (pathname.endsWith('/billing')) return 'billing';
  return 'menu';
}

export function sectionHref(restaurantId: string, s: Section): string {
  const base = `/dashboard/restaurants/${restaurantId}`;
  if (s === 'menu') return base;
  if (s === 'pos') return `${base}/pos`;
  if (s === 'history') return `${base}/orders/history`;
  if (s === 'stats') return `${base}/orders/stats`;
  if (s === 'items') return `${base}/orders/items`;
  return `${base}/${s}`;
}

export function isRole(v: unknown): v is Role {
  return v === 'OWNER' || v === 'MANAGER' || v === 'CASHIER' || v === 'KITCHEN' || v === 'COURIER';
}
