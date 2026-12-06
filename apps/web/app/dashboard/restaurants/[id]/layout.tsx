import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { HOME, SECTIONS, isRole, sectionHref, sectionOf } from '../../../../lib/roles';
import { translate } from '../../../../lib/i18n';
import { getServerLocale } from '../../../../lib/i18n/server';
import { API_URL } from '../../../../lib/api';
import OwnerShell, { Membership } from '../../../../components/owner/OwnerShell';
import NotAllowed from '../../../../components/owner/NotAllowed';
import SessionBootstrap from '../../../../components/owner/SessionBootstrap';

/**
 * One persistent owner shell for every page of a restaurant (builder,
 * overview, orders, analytics).
 *
 * This layout is a server component on purpose: the sidebar, the header, the
 * restaurant identity and the role gate are decided here, from the token
 * cookie, so the first paint is server HTML instead of something assembled
 * after hydration. The pages below it receive `children` and are rendered on
 * the server too.
 *
 * The role gate is enforced here and not in the browser: a section the role
 * may not open never renders its children at all, whatever URL was typed.
 */

type MembershipList = Membership[];

async function getJson<T>(path: string, token: string): Promise<{ data: T | null; status: number; code?: string }> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { code?: string } | null;
      return { data: null, status: res.status, code: body?.code };
    }
    const text = await res.text();
    return { data: text ? (JSON.parse(text) as T) : null, status: res.status };
  } catch {
    return { data: null, status: 0 };
  }
}

export default async function RestaurantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id: restaurantId } = await params;
  const [cookieStore, headerStore, locale] = await Promise.all([cookies(), headers(), getServerLocale()]);
  const t = (key: string) => translate(locale, key);
  const pathname = headerStore.get('x-pathname') ?? '';

  const token = cookieStore.get('accessToken')?.value;
  // A session that only has the token in localStorage is moved into the cookie
  // by the client and comes back as a normal server render.
  if (!token) return <SessionBootstrap />;

  const list = await getJson<MembershipList>('/restaurants', token);
  if (!list.data) redirect(list.status === 401 ? '/login' : '/dashboard');

  const mine = list.data.find((m) => m.restaurant.id === restaurantId);
  if (!mine || !isRole(mine.role)) redirect('/dashboard');
  const role = mine.role;

  // The courier cannot read the restaurant record; the membership carries the name.
  let name = mine.restaurant.name ?? '';
  let slug = mine.restaurant.slug ?? '';
  let disabled = false;
  if (role !== 'COURIER') {
    const rest = await getJson<{ name: string; slug: string }>(`/restaurants/${restaurantId}`, token);
    if (rest.data) {
      name = rest.data.name;
      slug = rest.data.slug;
    } else if (rest.code === 'STAFF_DISABLED_BY_PLAN') {
      disabled = true;
    }
  }

  const section = sectionOf(pathname);
  const allowed = SECTIONS[role].includes(section);

  return (
    <OwnerShell
      restaurantId={restaurantId}
      restaurantName={name}
      slug={slug}
      active={section}
      pathKey={pathname}
      role={role}
      memberships={list.data}
    >
      {disabled ? (
        <div className="staff-disabled" role="alert">
          <h2>{t('disabled.title')}</h2>
          <p>{t('disabled.body')}</p>
        </div>
      ) : allowed ? (
        children
      ) : (
        <NotAllowed role={role} restaurantId={restaurantId} />
      )}
    </OwnerShell>
  );
}
