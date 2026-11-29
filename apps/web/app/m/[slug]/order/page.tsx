import { notFound } from 'next/navigation';
import { API_URL } from '../../../../lib/api';
import { asHex, getTemplate } from '../../../../lib/templates';
import { OrderReturnClient } from './order-return-client';

interface ApiPayload {
  restaurant: {
    name: string; nameEn?: string | null; nameFr?: string | null;
    slug: string; currency: string; locale: string; logoUrl: string | null;
  };
  menu: { theme: Record<string, string> | null };
}

async function loadMenu(slug: string): Promise<ApiPayload | null> {
  try {
    const res = await fetch(`${API_URL}/public/menus/${slug}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as ApiPayload;
  } catch {
    return null;
  }
}

/**
 * Payment return + order tracking page. Rendered with the restaurant's own
 * template palette so it reads as the restaurant's page, not a bare card.
 */
export default async function OrderReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const data = await loadMenu(slug);
  if (!data) notFound();

  const t = data.menu.theme ?? {};
  const tpl = getTemplate(typeof t.template === 'string' ? t.template : undefined);
  const colors = {
    bg: asHex(t.backgroundColor) ?? tpl.bg,
    fg: asHex(t.textColor) ?? tpl.fg,
    card: asHex(t.cardColor) ?? tpl.card,
    accent: asHex(t.primaryColor) ?? tpl.accent,
  };
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

  return (
    <OrderReturnClient
      slug={slug}
      colors={colors}
      radius={tpl.radius}
      restaurantName={data.restaurant.name}
      logoUrl={data.restaurant.logoUrl}
      initialLang={first(sp.lang)}
    />
  );
}
