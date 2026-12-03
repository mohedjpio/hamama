/**
 * Public-menu template registry (API side). The web app mirrors these ids in
 * apps/web/lib/templates.ts, which carries the visual definitions. Keep the
 * two in sync: an id the API accepts must render in the web app.
 */
export interface TemplateMeta {
  id: string;
  nameAr: string;
  nameEn: string;
  layout: 'list' | 'grid' | 'compact' | 'hero' | 'elegant' | 'board' | 'magazine' | 'bistro' | 'minimal' | 'orbit' | 'slider' | 'blendy' | 'flavio';
}

export const MENU_TEMPLATES: TemplateMeta[] = [
  { id: 'classic', nameAr: 'كلاسيكي', nameEn: 'Classic', layout: 'list' },
  { id: 'grid', nameAr: 'شبكة صور', nameEn: 'Photo Grid', layout: 'grid' },
  { id: 'compact', nameAr: 'مختصر', nameEn: 'Compact', layout: 'compact' },
  { id: 'hero', nameAr: 'صور كبيرة', nameEn: 'Big Photos', layout: 'hero' },
  { id: 'elegant', nameAr: 'راقي', nameEn: 'Elegant', layout: 'elegant' },
  { id: 'chalkboard', nameAr: 'سبورة كافيه', nameEn: 'Chalkboard', layout: 'board' },
  { id: 'magazine', nameAr: 'مجلة', nameEn: 'Magazine', layout: 'magazine' },
  { id: 'minimal', nameAr: 'بسيط', nameEn: 'Minimal', layout: 'minimal' },
  { id: 'modern-dark', nameAr: 'داكن عصري', nameEn: 'Modern Dark', layout: 'grid' },
  { id: 'cafe', nameAr: 'كافيه دافئ', nameEn: 'Warm Cafe', layout: 'list' },
  { id: 'bistro', nameAr: 'بيسترو', nameEn: 'Bistro', layout: 'bistro' },
  { id: 'fast-food', nameAr: 'سريع', nameEn: 'Fast Food', layout: 'grid' },
  { id: 'oriental', nameAr: 'شرقي', nameEn: 'Oriental', layout: 'list' },
  { id: 'seafood', nameAr: 'بحري', nameEn: 'Seafood', layout: 'hero' },
  { id: 'dessert', nameAr: 'حلويات', nameEn: 'Dessert', layout: 'grid' },
  { id: 'coffee', nameAr: 'قهوة مختصة', nameEn: 'Specialty Coffee', layout: 'compact' },
  { id: 'fine-dining', nameAr: 'فاخر', nameEn: 'Fine Dining', layout: 'elegant' },
  { id: 'street', nameAr: 'شارع', nameEn: 'Street Food', layout: 'compact' },
  { id: 'family', nameAr: 'عائلي', nameEn: 'Family', layout: 'grid' },
  { id: 'juice', nameAr: 'عصائر', nameEn: 'Juice Bar', layout: 'list' },
  { id: 'orbit', nameAr: 'دائري 3D', nameEn: 'Circular 3D', layout: 'orbit' },
  { id: 'slider', nameAr: 'سلايدر', nameEn: 'Slider', layout: 'slider' },
  { id: 'blendy', nameAr: 'عرض بطل', nameEn: 'Blendy Hero', layout: 'blendy' },
  { id: 'flavio', nameAr: 'بطاقات صور', nameEn: 'Photo Cards', layout: 'flavio' },
  { id: 'ramadan', nameAr: 'رمضاني', nameEn: 'Ramadan', layout: 'elegant' },
];

export const TEMPLATE_IDS: readonly string[] = MENU_TEMPLATES.map((t) => t.id);

export function isTemplateId(value: unknown): value is string {
  return typeof value === 'string' && TEMPLATE_IDS.includes(value);
}
