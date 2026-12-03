import { MENU_TEMPLATES, TEMPLATE_IDS, isTemplateId } from '../../src/themes/templates';

describe('menu template registry (unit)', () => {
  it('offers at least 20 templates', () => {
    expect(MENU_TEMPLATES.length).toBeGreaterThanOrEqual(20);
  });

  it('ids are unique kebab-case slugs', () => {
    expect(new Set(TEMPLATE_IDS).size).toBe(TEMPLATE_IDS.length);
    for (const id of TEMPLATE_IDS) expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it('every template has Arabic and English names and a known layout', () => {
    const layouts = new Set(['list', 'grid', 'compact', 'hero', 'elegant', 'board', 'magazine', 'bistro', 'minimal', 'orbit', 'slider', 'blendy', 'flavio']);
    for (const t of MENU_TEMPLATES) {
      expect(t.nameAr.length).toBeGreaterThan(0);
      expect(t.nameEn.length).toBeGreaterThan(0);
      expect(layouts.has(t.layout)).toBe(true);
    }
  });

  it('includes the orbit and slider carousel templates', () => {
    const ids = MENU_TEMPLATES.map((t) => t.id);
    expect(ids).toContain('orbit');
    expect(ids).toContain('slider');
  });

  it('spans several genuinely different layout families', () => {
    const used = new Set(MENU_TEMPLATES.map((t) => t.layout));
    expect(used.size).toBeGreaterThanOrEqual(6);
  });

  it('isTemplateId accepts registry ids and rejects others', () => {
    expect(isTemplateId('grid')).toBe(true);
    expect(isTemplateId('nope')).toBe(false);
    expect(isTemplateId(42)).toBe(false);
  });
});
