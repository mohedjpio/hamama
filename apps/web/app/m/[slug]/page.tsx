import { notFound } from 'next/navigation';
import { API_URL } from '../../../lib/api';
import { formatPrice } from '../../../lib/format';
import type { Metadata } from 'next';

interface PublicMenuData {
  restaurant: { name: string; slug: string; currency: string; locale: string; logoUrl: string | null };
  menu: {
    name: string;
    theme: Record<string, string> | null;
    categories: Array<{
      id: string; name: string; nameEn: string | null;
      products: Array<{
        id: string; name: string; nameEn: string | null;
        description: string | null; descriptionEn: string | null;
        basePrice: string; isAvailable: boolean;
        images: Array<{ url: string; altText: string | null }>;
        variants: Array<{ id: string; name: string; nameEn: string | null; price: string }>;
        modifierGroups: Array<{
          id: string; name: string; minSelections: number; maxSelections: number;
          options: Array<{ id: string; name: string; priceAdjustment: string }>;
        }>;
      }>;
    }>;
  };
}

async function loadMenu(slug: string): Promise<PublicMenuData | null> {
  try {
    const res = await fetch(`${API_URL}/public/menus/${slug}`, { next: { revalidate: 60 } });
    if (!res.ok) return null;
    return (await res.json()) as PublicMenuData;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadMenu(slug);
  if (!data) return { title: 'القائمة غير متاحة' };
  return {
    title: `${data.restaurant.name} - المنيو`,
    description: `تصفح منيو ${data.restaurant.name} - ${data.menu.name}`,
  };
}

export default async function PublicMenuPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadMenu(slug);
  if (!data) notFound();

  const { restaurant, menu } = data;
  const isRtl = restaurant.locale === 'ar';
  const t = menu.theme ?? {};
  const theme = {
    '--menu-bg': t.backgroundColor ?? '#fbf7f0',
    '--menu-fg': t.textColor ?? '#1a1a1a',
    '--menu-accent': t.primaryColor ?? '#e2552f',
    '--menu-card': t.cardColor ?? '#ffffff',
    '--menu-radius': t.borderRadius ?? '14px',
    fontFamily: t.fontFamily ?? 'system-ui',
  } as React.CSSProperties;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} lang={restaurant.locale} style={{
      ...theme,
      background: 'var(--menu-bg)', color: 'var(--menu-fg)',
      minHeight: '100vh', maxWidth: 640, margin: '0 auto', padding: '1.25rem 1rem 4rem',
    }}>
      <header style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
        {restaurant.logoUrl && (
          <img src={restaurant.logoUrl} alt={restaurant.name} width={72} height={72}
            style={{ borderRadius: '50%', objectFit: 'cover' }} />
        )}
        <h1 style={{ fontSize: '1.6rem' }}>{restaurant.name}</h1>
        <p style={{ color: 'var(--menu-accent)', fontWeight: 600 }}>{menu.name}</p>
      </header>

      {menu.categories.map((c) => (
        <section key={c.id} style={{ marginBottom: '2rem' }}>
          <h2 style={{ fontSize: '1.2rem', borderBottom: `2px solid var(--menu-accent)`, paddingBottom: '0.35rem', marginBottom: '1rem' }}>
            {isRtl ? c.name : c.nameEn ?? c.name}
          </h2>
          {c.products.map((p) => (
            <article key={p.id} style={{
              background: 'var(--menu-card)', borderRadius: 'var(--menu-radius)',
              padding: '1rem', marginBottom: '0.9rem', display: 'flex', gap: '0.9rem',
              opacity: p.isAvailable ? 1 : 0.55,
            }}>
              {p.images[0] && (
                <img src={p.images[0].url} alt={p.images[0].altText ?? p.name} width={84} height={84}
                  style={{ borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
              )}
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <h3 style={{ fontSize: '1.05rem' }}>{isRtl ? p.name : p.nameEn ?? p.name}</h3>
                  <strong style={{ color: 'var(--menu-accent)', whiteSpace: 'nowrap' }}>
                    {formatPrice(p.basePrice, restaurant.currency, restaurant.locale)}
                  </strong>
                </div>
                {(isRtl ? p.description : p.descriptionEn ?? p.description) && (
                  <p style={{ fontSize: '0.9rem', opacity: 0.75, marginTop: '0.25rem' }}>
                    {isRtl ? p.description : p.descriptionEn ?? p.description}
                  </p>
                )}
                {p.variants.length > 0 && (
                  <ul style={{ listStyle: 'none', marginTop: '0.5rem', fontSize: '0.9rem' }}>
                    {p.variants.map((v) => (
                      <li key={v.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>{isRtl ? v.name : v.nameEn ?? v.name}</span>
                        <span>{formatPrice(v.price, restaurant.currency, restaurant.locale)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {p.modifierGroups.map((g) => (
                  <div key={g.id} style={{ marginTop: '0.5rem', fontSize: '0.85rem', opacity: 0.85 }}>
                    <span style={{ fontWeight: 600 }}>{g.name}: </span>
                    {g.options.map((o) => o.name).join('، ')}
                  </div>
                ))}
              </div>
            </article>
          ))}
        </section>
      ))}

      <footer style={{ textAlign: 'center', fontSize: '0.8rem', opacity: 0.6, marginTop: '2rem' }}>
        Powered by MenuSaaS
      </footer>
    </div>
  );
}
