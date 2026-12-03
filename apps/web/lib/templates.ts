/**
 * Public-menu template registry (web side). Mirrors the API registry in
 * apps/api/src/themes/templates.ts - keep ids in sync. Each template is a
 * layout family plus a full visual preset (palette, radius, weight scale).
 * Owner colors always override the preset; the layout never changes.
 */

export type TemplateLayout =
  | 'list' | 'grid' | 'compact' | 'hero' | 'elegant' | 'board' | 'magazine' | 'bistro' | 'minimal' | 'orbit' | 'slider' | 'blendy' | 'flavio';

export interface MenuTemplate {
  id: string;
  nameAr: string;
  nameEn: string;
  nameFr: string;
  layout: TemplateLayout;
  /** Default palette; any owner-set color wins over these. */
  bg: string;
  fg: string;
  card: string;
  accent: string;
  radius: string;
  /** Header presentation. */
  header: 'centered' | 'banner' | 'minimal' | 'ornate';
  /** Card elevation/border flavor. */
  surface: 'shadow' | 'flat' | 'bordered' | 'none';
  /** Base font weight for product names. */
  nameWeight: number;
}

export const MENU_TEMPLATES: MenuTemplate[] = [
  { id: 'classic', nameAr: 'كلاسيكي', nameEn: 'Classic', nameFr: 'Classique', layout: 'list',
    bg: '#fbf7f0', fg: '#221b13', card: '#ffffff', accent: '#c14e1d',
    radius: '14px', header: 'centered', surface: 'shadow', nameWeight: 700 },
  { id: 'grid', nameAr: 'شبكة صور', nameEn: 'Photo Grid', nameFr: 'Grille photo', layout: 'grid',
    bg: '#f6f4f1', fg: '#1f2937', card: '#ffffff', accent: '#0f766e',
    radius: '16px', header: 'centered', surface: 'shadow', nameWeight: 700 },
  { id: 'compact', nameAr: 'مختصر', nameEn: 'Compact', nameFr: 'Compact', layout: 'compact',
    bg: '#ffffff', fg: '#111827', card: '#ffffff', accent: '#b45309',
    radius: '8px', header: 'minimal', surface: 'none', nameWeight: 600 },
  { id: 'hero', nameAr: 'صور كبيرة', nameEn: 'Big Photos', nameFr: 'Grandes photos', layout: 'hero',
    bg: '#fafafa', fg: '#18181b', card: '#ffffff', accent: '#dc2626',
    radius: '18px', header: 'banner', surface: 'shadow', nameWeight: 800 },
  { id: 'elegant', nameAr: 'راقي', nameEn: 'Elegant', nameFr: 'Élégant', layout: 'elegant',
    bg: '#fdfbf7', fg: '#2c2620', card: '#fdfbf7', accent: '#a16207',
    radius: '4px', header: 'ornate', surface: 'none', nameWeight: 600 },
  { id: 'chalkboard', nameAr: 'سبورة كافيه', nameEn: 'Chalkboard', nameFr: 'Ardoise café', layout: 'board',
    bg: '#20241f', fg: '#f3f0e6', card: '#2a2f28', accent: '#e8b04b',
    radius: '6px', header: 'centered', surface: 'bordered', nameWeight: 700 },
  { id: 'magazine', nameAr: 'مجلة', nameEn: 'Magazine', nameFr: 'Magazine', layout: 'magazine',
    bg: '#ffffff', fg: '#1a1a1a', card: '#f7f5f2', accent: '#0369a1',
    radius: '10px', header: 'minimal', surface: 'flat', nameWeight: 800 },
  { id: 'minimal', nameAr: 'بسيط', nameEn: 'Minimal', nameFr: 'Minimaliste', layout: 'minimal',
    bg: '#ffffff', fg: '#111111', card: '#ffffff', accent: '#404040',
    radius: '2px', header: 'minimal', surface: 'none', nameWeight: 500 },
  { id: 'modern-dark', nameAr: 'داكن عصري', nameEn: 'Modern Dark', nameFr: 'Sombre moderne', layout: 'grid',
    bg: '#0e1116', fg: '#e8edf2', card: '#171c24', accent: '#38bdf8',
    radius: '14px', header: 'banner', surface: 'flat', nameWeight: 700 },
  { id: 'cafe', nameAr: 'كافيه دافئ', nameEn: 'Warm Cafe', nameFr: 'Café chaleureux', layout: 'list',
    bg: '#f6efe6', fg: '#3b2f24', card: '#fffdf9', accent: '#8c5a2b',
    radius: '18px', header: 'centered', surface: 'shadow', nameWeight: 700 },
  { id: 'bistro', nameAr: 'بيسترو', nameEn: 'Bistro', nameFr: 'Bistrot', layout: 'bistro',
    bg: '#f9f6ef', fg: '#26221b', card: '#f9f6ef', accent: '#166534',
    radius: '6px', header: 'ornate', surface: 'none', nameWeight: 600 },
  { id: 'fast-food', nameAr: 'سريع', nameEn: 'Fast Food', nameFr: 'Fast-food', layout: 'grid',
    bg: '#fff4e5', fg: '#1c1917', card: '#ffffff', accent: '#ea580c',
    radius: '12px', header: 'banner', surface: 'bordered', nameWeight: 800 },
  { id: 'oriental', nameAr: 'شرقي', nameEn: 'Oriental', nameFr: 'Oriental', layout: 'list',
    bg: '#f4ead9', fg: '#35281a', card: '#fffaf0', accent: '#9a3412',
    radius: '10px', header: 'ornate', surface: 'bordered', nameWeight: 700 },
  { id: 'seafood', nameAr: 'بحري', nameEn: 'Seafood', nameFr: 'Fruits de mer', layout: 'hero',
    bg: '#f0f7fa', fg: '#12303c', card: '#ffffff', accent: '#0e7490',
    radius: '16px', header: 'banner', surface: 'shadow', nameWeight: 700 },
  { id: 'dessert', nameAr: 'حلويات', nameEn: 'Dessert', nameFr: 'Desserts', layout: 'grid',
    bg: '#fdf2f6', fg: '#4a1d33', card: '#ffffff', accent: '#be185d',
    radius: '20px', header: 'centered', surface: 'shadow', nameWeight: 700 },
  { id: 'coffee', nameAr: 'قهوة مختصة', nameEn: 'Specialty Coffee', nameFr: 'Café de spécialité', layout: 'compact',
    bg: '#f3ede5', fg: '#2e2118', card: '#f3ede5', accent: '#6f4e37',
    radius: '4px', header: 'minimal', surface: 'none', nameWeight: 600 },
  { id: 'fine-dining', nameAr: 'فاخر', nameEn: 'Fine Dining', nameFr: 'Gastronomique', layout: 'elegant',
    bg: '#101010', fg: '#e8e2d4', card: '#101010', accent: '#c9a227',
    radius: '2px', header: 'ornate', surface: 'none', nameWeight: 500 },
  { id: 'street', nameAr: 'شارع', nameEn: 'Street Food', nameFr: 'Street food', layout: 'compact',
    bg: '#fffbeb', fg: '#1f2937', card: '#ffffff', accent: '#dc2626',
    radius: '10px', header: 'banner', surface: 'bordered', nameWeight: 700 },
  { id: 'family', nameAr: 'عائلي', nameEn: 'Family', nameFr: 'Familial', layout: 'grid',
    bg: '#eff6ff', fg: '#1e3a5f', card: '#ffffff', accent: '#2563eb',
    radius: '20px', header: 'centered', surface: 'shadow', nameWeight: 700 },
  { id: 'juice', nameAr: 'عصائر', nameEn: 'Juice Bar', nameFr: 'Bar à jus', layout: 'list',
    bg: '#f7fee7', fg: '#1a2e05', card: '#ffffff', accent: '#65a30d',
    radius: '16px', header: 'centered', surface: 'flat', nameWeight: 700 },
  { id: 'orbit', nameAr: 'دائري 3D', nameEn: 'Circular 3D', nameFr: 'Circulaire 3D', layout: 'orbit',
    bg: '#0b0b13', fg: '#eceaf4', card: '#171722', accent: '#a78bfa',
    radius: '18px', header: 'minimal', surface: 'flat', nameWeight: 700 },
  { id: 'slider', nameAr: 'سلايدر', nameEn: 'Slider', nameFr: 'Slider', layout: 'slider',
    bg: '#e9ece3', fg: '#232a22', card: '#f6f7f2', accent: '#5a7250',
    radius: '18px', header: 'minimal', surface: 'none', nameWeight: 800 },
  { id: 'blendy', nameAr: 'عرض بطل', nameEn: 'Blendy Hero', nameFr: 'Héro Blendy', layout: 'blendy',
    bg: '#fdf4e7', fg: '#33261c', card: '#ffffff', accent: '#d9552c',
    radius: '24px', header: 'minimal', surface: 'flat', nameWeight: 800 },
  { id: 'flavio', nameAr: 'بطاقات صور', nameEn: 'Photo Cards', nameFr: 'Cartes photo', layout: 'flavio',
    bg: '#fff8f1', fg: '#241a12', card: '#ffffff', accent: '#c14e1d',
    radius: '22px', header: 'minimal', surface: 'shadow', nameWeight: 800 },
  { id: 'ramadan', nameAr: 'رمضاني', nameEn: 'Ramadan', nameFr: 'Ramadan', layout: 'elegant',
    bg: '#0f2b1d', fg: '#e8dfc8', card: '#0f2b1d', accent: '#d4af37',
    radius: '6px', header: 'ornate', surface: 'none', nameWeight: 600 },
];

export const DEFAULT_TEMPLATE = MENU_TEMPLATES[0];

export function getTemplate(id: unknown): MenuTemplate {
  return MENU_TEMPLATES.find((t) => t.id === id) ?? DEFAULT_TEMPLATE;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
export function asHex(value: unknown): string | null {
  return typeof value === 'string' && HEX.test(value) ? value : null;
}
