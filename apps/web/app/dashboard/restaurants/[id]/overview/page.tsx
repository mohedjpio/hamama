import { cookies } from 'next/headers';
import { API_URL } from '../../../../../lib/api';
import OwnerOverviewClient, { InitialOverview, Order, OrderStats, Overview, Restaurant } from './OverviewClient';

/**
 * The overview's first paint is rendered here, on the server, so the numbers
 * are in the HTML instead of arriving after mount. The client component takes
 * over as soon as it mounts and refetches exactly as it always did, so live
 * updates and the 7/30 day switch behave unchanged.
 *
 * Every fetch is best-effort: if the token is missing or the API refuses, the
 * page renders with no initial data and the client does what it did before.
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

export default async function OwnerOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: restaurantId } = await params;
  const token = (await cookies()).get('accessToken')?.value;

  let initial: InitialOverview | null = null;
  if (token) {
    const [restaurant, stats, views, orders] = await Promise.all([
      get<Restaurant>(`/restaurants/${restaurantId}`, token),
      get<OrderStats>(`/restaurants/${restaurantId}/analytics/orders?days=30`, token),
      get<Overview>(`/restaurants/${restaurantId}/analytics/overview?days=30`, token),
      get<Order[]>(`/restaurants/${restaurantId}/orders?limit=50`, token),
    ]);
    if (restaurant && stats && views && orders) {
      initial = {
        restaurant,
        stats,
        views,
        orders: [...orders].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)),
      };
    }
  }

  return <OwnerOverviewClient initial={initial} />;
}
