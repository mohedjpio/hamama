import { notFound } from 'next/navigation';
import { API_URL } from '../../../lib/api';
import { asHex, getTemplate } from '../../../lib/templates';
import { MenuRenderer, PublicMenuData } from '../../../components/menu-templates/MenuRenderer';
import type { TableCtx } from '../../../components/menu-templates/ordering';
import { menuStringsFor } from '../../../lib/i18n/menu-server';
import type { Metadata } from 'next';

interface ApiPayload extends PublicMenuData {
  menu: PublicMenuData['menu'] & { theme: Record<string, string> | null };
}

async function loadMenu(slug: string): Promise<ApiPayload | null> {
  try {
    // Freshness is owned by the API's own cache, which is invalidated on
    // every mutation (publish, edits, suspension). A blind 60s Next cache on
    // top would keep suspended/unpublished menus visible after the fact.
    const res = await fetch(`${API_URL}/public/menus/${slug}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as ApiPayload;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadMenu(slug);
  if (!data) return { title: 'Menu unavailable' };
  const r = data.restaurant;
  const name = r.locale === 'en' ? r.nameEn ?? r.name : r.locale === 'fr' ? r.nameFr ?? r.nameEn ?? r.name : r.name;
  const menuName = r.locale === 'en' ? data.menu.nameEn ?? data.menu.name : r.locale === 'fr' ? data.menu.nameFr ?? data.menu.nameEn ?? data.menu.name : data.menu.name;
  return {
    title: `${name} - Menu`,
    description: `${name} - ${menuName}`,
  };
}

export default async function PublicMenuPage({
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

  // Live-preview overrides for the builder's design tab. They only affect
  // this render (never persisted), are validated before use, and let the
  // owner see a template/colors before saving.
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

  // A table QR code carries ?t=<table token>: the guest is sitting at that
  // table, so the order is dine-in against it. An unknown token means the
  // owner rotated or removed the code, so say that instead of taking an order
  // for a table that no longer exists.
  const tableToken = first(sp.t);
  let table: TableCtx | null = null;
  let tableGone = false;
  if (tableToken) {
    try {
      const res = await fetch(`${API_URL}/public/tables/${encodeURIComponent(tableToken)}`, { cache: 'no-store' });
      if (res.ok) {
        const ctx = await res.json();
        // A token for another restaurant must not switch this menu into table mode.
        if (ctx?.restaurant?.slug === slug && typeof ctx?.table?.name === 'string') {
          table = {
            token: tableToken,
            name: ctx.table.name,
            shiftOpen: ctx.shiftOpen === true,
            sessionId: typeof ctx.sessionId === 'string' ? ctx.sessionId : null,
          };
        } else tableGone = true;
      } else tableGone = true;
    } catch { tableGone = true; }
  }

  if (tableGone) {
    const loc = data.restaurant.locale;
    const msg = loc === 'en'
      ? 'This table code is not valid — ask a member of staff.'
      : loc === 'fr'
        ? "Ce code de table n'est pas valide — demandez au personnel."
        : 'كود الطاولة مش صالح — اسأل الاستاف عن كود جديد.';
    return (
      <main dir={loc === 'en' || loc === 'fr' ? 'ltr' : 'rtl'} style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '2rem', background: '#fff', color: '#111', textAlign: 'center' }}>
        <p style={{ fontSize: '1.05rem', fontWeight: 700, maxWidth: 380, lineHeight: 1.7 }}>{msg}</p>
      </main>
    );
  }
  const templateId = first(sp.template) ?? (typeof t.template === 'string' ? t.template : undefined);
  const tpl = getTemplate(templateId);

  const colors = {
    bg: asHex(first(sp.backgroundColor)) ?? asHex(t.backgroundColor) ?? tpl.bg,
    fg: asHex(first(sp.textColor)) ?? asHex(t.textColor) ?? tpl.fg,
    card: asHex(first(sp.cardColor)) ?? asHex(t.cardColor) ?? tpl.card,
    accent: asHex(first(sp.primaryColor)) ?? asHex(t.primaryColor) ?? tpl.accent,
  };

  // Customer's display language: ?lang=ar|en|fr wins, else restaurant default.
  const lang = first(sp.lang);

  // Design-override params mean this render is the builder's live preview
  // iframe, not a customer: analytics events stay off (and carousels can
  // auto-advance so the owner sees the motion).
  const isPreview = ['template', 'backgroundColor', 'textColor', 'cardColor', 'primaryColor'].some((k) => sp[k] !== undefined);
  // Same rule MenuRenderer uses, so the one language the customer sees is the one shipped.
  const eff = lang === 'en' || lang === 'fr' || lang === 'ar' ? lang : data.restaurant.locale;
  const strLang = eff === 'en' ? 'en' : eff === 'fr' ? 'fr' : 'ar';
  const strings = { lang: strLang, dict: menuStringsFor(strLang) };
  return <MenuRenderer data={data} tpl={tpl} colors={colors} lang={lang} preview={isPreview} strings={strings} table={table} />;
}
