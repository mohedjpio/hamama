'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MenuRenderer } from './MenuRenderer';
import type { PublicMenuData } from './MenuRenderer';
import type { MenuTemplate } from '../../lib/templates';
import { useI18n } from '../I18n';
import { pickMenuStrings } from '../../lib/i18n/menu-strings';

/** Live animated thumbnail of a menu template for the dashboard picker.
 *  Renders the REAL MenuRenderer with sample data, scaled down and made
 *  inert, so the owner sees exactly how each template moves (orbit ring
 *  rotates, slider slides, entrance motion plays) before choosing. */

const STAGE_W = 400;
const STAGE_H = 300;

type SampleProduct = PublicMenuData['menu']['categories'][number]['products'][number];

function prod(id: string, name: string, nameEn: string, price: number, desc?: string, descEn?: string, withVariants = false): SampleProduct {
  return {
    id, name, nameEn, nameFr: null,
    description: desc ?? null, descriptionEn: descEn ?? null, descriptionFr: null,
    basePrice: String(price), isAvailable: true, images: [],
    variants: withVariants
      ? [
          { id: `${id}-v1`, name: 'وسط', nameEn: 'Medium', nameFr: null, price: String(price) },
          { id: `${id}-v2`, name: 'كبير', nameEn: 'Large', nameFr: null, price: String(price + 35) },
        ]
      : [],
    modifierGroups: [],
  };
}

const SAMPLE: PublicMenuData = {
  openNow: true,
  nextOpen: null,
  restaurant: {
    name: 'مطعم النيل', nameEn: 'Nile House', nameFr: null,
    description: 'مشويات وأسماك طازة', descriptionEn: 'Grills and fresh fish', descriptionFr: null,
    slug: '__template-preview__', currency: 'EGP', locale: 'ar', logoUrl: null,
  },
  menu: {
    name: 'المنيو', nameEn: 'Menu', nameFr: null,
    categories: [
      {
        id: 'pv-c1', name: 'مشويات', nameEn: 'Grills', nameFr: null,
        products: [
          prod('pv-p1', 'كباب حلبي', 'Aleppo Kebab', 120, 'لحم ضأن متبل على الفحم', 'Charcoal lamb'),
          prod('pv-p2', 'سمك بلطي مشوي', 'Grilled Tilapia', 95, undefined, undefined, true),
          prod('pv-p3', 'شيش طاووق', 'Shish Tawook', 110),
          prod('pv-p4', 'ريش ضأن', 'Lamb Chops', 180),
        ],
      },
      {
        id: 'pv-c2', name: 'مشروبات', nameEn: 'Drinks', nameFr: null,
        products: [
          prod('pv-p5', 'شاي', 'Tea', 15),
          prod('pv-p6', 'عصير مانجو', 'Mango Juice', 35),
        ],
      },
    ],
  },
};

export function TemplatePreview({ tpl, lang }: { tpl: MenuTemplate; lang: string }) {
  const { catalog } = useI18n();
  const strings = useMemo(() => ({ lang, dict: pickMenuStrings(catalog) }), [lang, catalog]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.35);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / STAGE_W);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={boxRef} dir="ltr" aria-hidden inert
      style={{ height: STAGE_H, overflow: 'hidden', borderRadius: 6, background: tpl.bg, marginBottom: 6 }}>
      <div style={{ width: STAGE_W, height: STAGE_H / scale, transform: `scale(${scale})`, transformOrigin: 'top left', pointerEvents: 'none' }}>
        <MenuRenderer data={SAMPLE} tpl={tpl} colors={{ bg: tpl.bg, fg: tpl.fg, card: tpl.card, accent: tpl.accent }} lang={lang} preview strings={strings} />
      </div>
    </div>
  );
}
