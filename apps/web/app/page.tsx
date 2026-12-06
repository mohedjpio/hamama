import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Nav from '../components/Nav';
import Footer from '../components/Footer';
import { API_URL, mediaUrl } from '../lib/api';
import { dirOf } from '../lib/i18n/core';
import { translate } from '../lib/i18n';
import { getServerLocale } from '../lib/i18n/server';

/**
 * The public directory: the home route. Every restaurant that is serving, with
 * its own logo, cuisine and area, searchable in Arabic by restaurant name or by
 * a dish on its menu.
 *
 * Rendered on the server, from the same API the rest of the site uses, so the
 * restaurant names and links are in the HTML a crawler receives. The search box
 * is a plain GET form: a search is a URL, which means it can be shared, bookmarked
 * and indexed, and the page needs no client JavaScript to work.
 */

export const dynamic = 'force-dynamic';

interface DirItem {
  id: string;
  slug: string;
  name: string;
  nameEn: string | null;
  logoUrl: string | null;
  cuisine: string | null;
  area: string | null;
  isOpenNow: boolean;
  menuPath: string;
}

interface DirPayload {
  items: DirItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  areas: string[];
  cuisines: string[];
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

async function loadDirectory(params: { q: string; area: string; cuisine: string; page: number }): Promise<DirPayload | null> {
  const query = new URLSearchParams();
  if (params.q) query.set('q', params.q);
  if (params.area) query.set('area', params.area);
  if (params.cuisine) query.set('cuisine', params.cuisine);
  query.set('page', String(params.page));
  try {
    // The directory changes as owners publish and suspend; nothing here is worth
    // caching on top of the API.
    const res = await fetch(`${API_URL}/public/restaurants?${query.toString()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as DirPayload;
  } catch {
    return null;
  }
}

function href(params: { q?: string; area?: string; cuisine?: string; page?: number }): string {
  const query = new URLSearchParams();
  if (params.q) query.set('q', params.q);
  if (params.area) query.set('area', params.area);
  if (params.cuisine) query.set('cuisine', params.cuisine);
  if (params.page && params.page > 1) query.set('page', String(params.page));
  const s = query.toString();
  return s ? `/?${s}` : '/';
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);
  const q = first(sp.q);
  const title = q ? `${q} — ${t('directory.title')}` : t('directory.title');
  const description = t('directory.lead');
  return {
    title,
    description,
    alternates: { canonical: q ? href({ q }) : '/' },
    openGraph: { title, description, type: 'website', locale: locale === 'ar' ? 'ar_EG' : locale },
    robots: q ? { index: false, follow: true } : { index: true, follow: true },
  };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const locale = await getServerLocale();
  const t = (k: string) => translate(locale, k);
  const q = first(sp.q).trim();
  const area = first(sp.area).trim();
  const cuisine = first(sp.cuisine).trim();
  const page = Math.max(1, Number.parseInt(first(sp.page) || '1', 10) || 1);

  const data = await loadDirectory({ q, area, cuisine, page });
  const items = data?.items ?? [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const searching = Boolean(q || area || cuisine);
  const suggestions = locale === 'ar' ? ['كبسة', 'شاورما', 'بيتزا', 'قهوة'] : ['kabsa', 'shawarma', 'pizza', 'coffee'];

  // Absolute URLs for the structured data: a crawler has no base to resolve against.
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  const origin = host ? `${h.get('x-forwarded-proto') ?? 'http'}://${host}` : '';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: t('directory.title'),
    numberOfItems: data?.total ?? 0,
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: (page - 1) * (data?.pageSize ?? items.length) + i + 1,
      item: {
        '@type': 'Restaurant',
        name: item.name,
        url: `${origin}/m/${item.slug}`,
        ...(item.logoUrl ? { image: mediaUrl(item.logoUrl) ?? undefined } : {}),
        ...(item.cuisine ? { servesCuisine: item.cuisine } : {}),
        ...(item.area ? { address: { '@type': 'PostalAddress', addressLocality: item.area } } : {}),
      },
    })),
  };

  return (
    <>
      <Nav />
      <main className="container dir-main">
        <section className="dir-hero">
          <span className="dir-orb" aria-hidden="true" />
          <p className="dir-kicker">{t('directory.kicker')}</p>
          <h1 className="dir-title">{t('directory.title')}</h1>
          <p className="dir-lead">{t('directory.lead')}</p>
          <div className="dir-hero-actions">
            <a className="btn btn-primary btn-shine" href="/register">{t('directory.join')}</a>
            <a className="btn btn-ghost" href="/pricing">{t('nav.pricing')}</a>
          </div>
        </section>

        <form className="dir-search" method="get" action="/" role="search">
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={t('directory.searchPlaceholder')}
            aria-label={t('directory.searchPlaceholder')}
            maxLength={80}
          />
          <select name="area" defaultValue={area} aria-label={t('directory.area')}>
            <option value="">{t('directory.allAreas')}</option>
            {(data?.areas ?? []).map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select name="cuisine" defaultValue={cuisine} aria-label={t('directory.cuisine')}>
            <option value="">{t('directory.allCuisines')}</option>
            {(data?.cuisines ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button className="btn btn-primary" type="submit">{t('directory.search')}</button>
        </form>

        {searching && (
          <p className="dir-count">
            {t('directory.results').replace('{count}', String(data?.total ?? 0))}
            {q ? <> · «{q}»</> : null}
          </p>
        )}

        {!data ? (
          <div className="dir-empty">
            <p>{t('directory.apiDown')}</p>
          </div>
        ) : items.length === 0 ? (
          <div className="dir-empty">
            <h2>{t('directory.emptyTitle')}</h2>
            <p>{t('directory.emptyText')}</p>
            <p className="dir-try">
              {t('directory.tryLabel')}{' '}
              {suggestions.map((s) => (
                <a key={s} href={href({ q: s })} className="dir-chip">{s}</a>
              ))}
            </p>
          </div>
        ) : (
          <ul className="dir-grid">
            {items.map((item, i) => (
              <li key={item.id} className="dir-card" style={{ ['--i' as string]: String(Math.min(i, 11)) }}>
                <a href={item.menuPath} className="dir-card-link">
                  <span className="dir-logo">
                    {item.logoUrl ? (
                      // Below-the-fold logos wait; the first row does not.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mediaUrl(item.logoUrl) ?? ''}
                        alt={item.name}
                        loading={i < 3 ? 'eager' : 'lazy'}
                        decoding="async"
                        width={72}
                        height={72}
                      />
                    ) : (
                      <span className="dir-logo-fallback" aria-hidden="true">{item.name.trim().charAt(0)}</span>
                    )}
                  </span>
                  <span className="dir-card-body">
                    <strong className="dir-name">{item.name}</strong>
                    <span className="dir-meta">
                      {item.cuisine ? <span className="dir-chip dir-chip-soft">{item.cuisine}</span> : null}
                      {item.area ? <span className="dir-chip dir-chip-soft">{item.area}</span> : null}
                    </span>
                    <span className={item.isOpenNow ? 'dir-open' : 'dir-closed'}>
                      <span className="dir-dot" aria-hidden="true" />
                      {item.isOpenNow ? t('directory.openNow') : t('directory.closedNow')}
                    </span>
                  </span>
                  <span className="dir-go" aria-hidden="true">←</span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {data && pages > 1 && (
          <nav className="dir-pager" aria-label={t('directory.title')}>
            {page > 1 && <a className="btn btn-ghost" href={href({ q, area, cuisine, page: page - 1 })}>{t('directory.prev')}</a>}
            <span className="dir-page-count">{t('directory.pageOf').replace('{page}', String(page)).replace('{pages}', String(pages))}</span>
            {data.hasMore && <a className="btn btn-ghost" href={href({ q, area, cuisine, page: page + 1 })}>{t('directory.next')}</a>}
          </nav>
        )}

        <section className="dir-foot">
          <span>{t('directory.kicker')}</span>
          <a href="/welcome">{t('directory.about')}</a>
          <a href="/features">{t('nav.features')}</a>
          <a href="/pricing">{t('nav.pricing')}</a>
          <a href="/faq">{t('nav.faq')}</a>
          <a href="/contact">{t('nav.contact')}</a>
        </section>
      </main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Footer />
    </>
  );
}
