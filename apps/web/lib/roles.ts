export type Role = 'OWNER' | 'MANAGER' | 'CASHIER' | 'KITCHEN' | 'COURIER';
export type Section = 'overview' | 'orders' | 'kitchen' | 'courier' | 'couriers' | 'menu' | 'analytics' | 'team' | 'billing';

/** Which dashboard sections each role may open. The API enforces the same rules; this only drives navigation. */
export const SECTIONS: Record<Role, Section[]> = {
  OWNER: ['overview', 'orders', 'kitchen', 'couriers', 'menu', 'analytics', 'team', 'billing'],
  MANAGER: ['overview', 'orders', 'kitchen', 'couriers', 'menu', 'analytics'],
  CASHIER: ['orders'],
  KITCHEN: ['kitchen'],
  COURIER: ['courier'],
};

export const HOME: Record<Role, Section> = { OWNER: 'overview', MANAGER: 'overview', CASHIER: 'orders', KITCHEN: 'kitchen', COURIER: 'courier' };

export function sectionOf(pathname: string): Section {
  if (pathname.endsWith('/overview')) return 'overview';
  if (pathname.endsWith('/orders')) return 'orders';
  if (pathname.endsWith('/kitchen')) return 'kitchen';
  if (pathname.endsWith('/courier')) return 'courier';
  if (pathname.endsWith('/couriers')) return 'couriers';
  if (pathname.endsWith('/analytics')) return 'analytics';
  if (pathname.endsWith('/team')) return 'team';
  if (pathname.endsWith('/billing')) return 'billing';
  return 'menu';
}

export function sectionHref(restaurantId: string, s: Section): string {
  const base = `/dashboard/restaurants/${restaurantId}`;
  return s === 'menu' ? base : `${base}/${s}`;
}

export function isRole(v: unknown): v is Role {
  return v === 'OWNER' || v === 'MANAGER' || v === 'CASHIER' || v === 'KITCHEN' || v === 'COURIER';
}
