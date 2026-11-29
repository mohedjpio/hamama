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
    '--menu-fg': t.textColor ?? '#221b13',
    '--menu-accent': t.primaryColor ?? '#c14e1d',
    '--menu-card': t.cardColor ?? '#ffffff',
    '--menu-radius': t.borderRadius ?? '14px',
    fontFamily: t.fontFamily ?? 'inherit',
  } as React.CSSProperties;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} lang={restaurant.locale} style={{
      ...theme,
      background: 'var(--menu-bg)', color: 'var(--menu-fg)',
      minHeight: '100vh',
    }}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '2rem 1rem 4rem' }}>
        <header style={{ textAlign: 'center', marginBottom: '2rem' }}>
          {restaurant.logoUrl && (
            <img src={restaurant.logoUrl} alt={restaurant.name} width={76} height={76}
              style={{ borderRadius: '50%', objectFit: 'cover', border: '3px solid var(--menu-card)', boxShadow: '0 2px 10px rgba(0,0,0,0.08)' }} />
          )}
          <h1 style={{ fontSize: '1.7rem', fontWeight: 800, marginTop: restaurant.logoUrl ? '0.6rem' : 0 }}>{restaurant.name}</h1>
          <p style={{ color: 'var(--menu-accent)', fontWeight: 700, marginTop: '0.15rem' }}>{menu.name}</p>
        </header>

        {menu.categories.map((c) => (
          <section key={c.id} style={{ marginBottom: '2.2rem' }}>
            <h2 style={{
              fontSize: '1.15rem', fontWeight: 800, marginBottom: '0.9rem',
              display: 'flex', alignItems: 'center', gap: '0.7rem',
            }}>
              <span style={{ width: 26, height: 3, background: 'var(--menu-accent)', borderRadius: 2, display: 'inline-block' }} />
              {isRtl ? c.name : c.nameEn ?? c.name}
            </h2>
            <div style={{ display: 'grid', gap: '0.85rem' }}>
              {c.products.map((p) => (
                <article key={p.id} style={{
                  background: 'var(--menu-card)', borderRadius: 'var(--menu-radius)',
                  padding: '1rem', display: 'flex', gap: '0.95rem',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                  opacity: p.isAvailable ? 1 : 0.55,
                }}>
                  {p.images[0] && (
                    <img src={p.images[0].url} alt={p.images[0].altText ?? p.name} width={84} height={84}
                      style={{ borderRadius: 10, objectFit: 'cover', flexShrink: 0 }} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'baseline' }}>
                      <h3 style={{ fontSize: '1.02rem', fontWeight: 700 }}>{isRtl ? p.name : p.nameEn ?? p.name}</h3>
                      <strong style={{ color: 'var(--menu-accent)', whiteSpace: 'nowrap', fontSize: '1.02rem' }}>
                        {formatPrice(p.basePrice, restaurant.currency, restaurant.locale)}
                      </strong>
                    </div>
                    {(isRtl ? p.description : p.descriptionEn ?? p.description) && (
                      <p style={{ fontSize: '0.88rem', opacity: 0.72, marginTop: '0.25rem', lineHeight: 1.6 }}>
                        {isRtl ? p.description : p.descriptionEn ?? p.description}
                      </p>
                    )}
                    {p.variants.length > 0 && (
                      <ul style={{ listStyle: 'none', marginTop: '0.55rem', fontSize: '0.88rem', display: 'grid', gap: '0.2rem' }}>
                        {p.variants.map((v) => (
                          <li key={v.id} style={{ display: 'flex', justifyContent: 'space-between', opacity: 0.9 }}>
                            <span>{isRtl ? v.name : v.nameEn ?? v.name}</span>
                            <span style={{ fontWeight: 600 }}>{formatPrice(v.price, restaurant.currency, restaurant.locale)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {p.modifierGroups.map((g) => (
                      <div key={g.id} style={{ marginTop: '0.5rem', fontSize: '0.84rem', opacity: 0.8 }}>
                        <span style={{ fontWeight: 700 }}>{g.name}: </span>
                        {g.options.map((o) => o.name).join('، ')}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}

        <footer style={{ textAlign: 'center', fontSize: '0.78rem', opacity: 0.55, marginTop: '2.5rem' }}>
          Powered by MenuSaaS
        </footer>
      </div>
    </div>
  );
}
