import { cookies } from 'next/headers';
import { API_URL } from '../../../../../lib/api';
import type { Order } from '../../../../../components/orders/types';
import OrdersClient from './OrdersClient';

/**
 * The order board's first paint comes from the server: the board rows and the
 * caller's role for this restaurant are fetched here, so the cashier's screen
 * has its orders in the HTML instead of after a round trip. The client keeps
 * every live behaviour it had (the poll, filters, the age filter, printing).
 */
async function get<T>(path: string, token: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_URL}${path}`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export default async function OrdersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: restaurantId } = await params;
  const token = (await cookies()).get('accessToken')?.value;

  let initialOrders: Order[] | null = null;
  let initialRole: string | null = null;
  if (token) {
    const [orders, memberships] = await Promise.all([
      get<Order[]>(`/restaurants/${restaurantId}/orders`, token),
      get<{ role: string; restaurant: { id: string } }[]>('/restaurants', token),
    ]);
    initialOrders = orders;
    initialRole = memberships?.find((m) => m.restaurant.id === restaurantId)?.role ?? null;
  }

  return <OrdersClient initialOrders={initialOrders} initialRole={initialRole} />;
}
