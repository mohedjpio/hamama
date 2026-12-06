'use client';
import { MENU_TEMPLATES, getTemplate } from '../../lib/templates';
import { TemplatePreview } from '../menu-templates/TemplatePreview';

export type MenuDesign = {
  template: string;
  primaryColor: string;
  backgroundColor: string;
  textColor: string;
  cardColor: string;
};

/**
 * The look of the menu: the template grid, the four colours and the live
 * preview. It only renders and reports what was picked - the page owns the
 * state and the save, because the same save also carries the menu's names.
 */
export default function DesignCard({
  design, onChange, onSave, message, previewUrl, locale, t,
}: {
  design: MenuDesign;
  onChange: (next: MenuDesign) => void;
  onSave: () => void;
  message: string;
  previewUrl: string;
  locale: string;
  t: (key: string) => string;
}) {
  const colors = [
    ['primaryColor', t('builder.accentColor')],
    ['backgroundColor', t('builder.bgColor')],
    ['textColor', t('builder.textColor')],
    ['cardColor', t('builder.cardColor')],
  ] as const;

  return (
    <section className="card" style={{ marginTop: '1.25rem' }}>
      <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.design')}</h2>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '0.6rem' }}>
        {MENU_TEMPLATES.map((tpl) => (
          <div key={tpl.id} role="button" tabIndex={0} aria-pressed={design.template === tpl.id}
            onClick={() => onChange({ ...design, template: tpl.id })}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange({ ...design, template: tpl.id }); } }}
            style={{
              border: design.template === tpl.id ? `2px solid ${getTemplate(tpl.id).accent}` : '1px solid var(--border)',
              borderRadius: 10, padding: '0.5rem', cursor: 'pointer', textAlign: 'center',
              background: tpl.bg, color: tpl.fg,
            }}>
            {/* The preview is a picture of a menu: its own buttons and links must not be reachable inside this one. */}
            <div inert aria-hidden="true" style={{ pointerEvents: 'none' }}><TemplatePreview tpl={tpl} lang={locale} /></div>
            <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>{locale === 'en' ? tpl.nameEn : locale === 'fr' ? (tpl.nameFr ?? tpl.nameEn) : tpl.nameAr}</span>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem', flexWrap: 'wrap' }}>
        {colors.map(([key, label]) => (
          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.9rem' }}>
            <input type="color" value={design[key]}
              onChange={(e) => onChange({ ...design, [key]: e.target.value })}
              style={{ width: 36, height: 36, border: 'none', background: 'none', padding: 0, cursor: 'pointer' }} />
            {label}
          </label>
        ))}
        <button onClick={onSave} className="btn btn-primary" style={{ padding: '0.45rem 1.1rem' }}>{t('builder.saveDesign')}</button>
      </div>
      {message && <p className="small" style={{ marginTop: '0.6rem', color: 'var(--accent, var(--accent))' }}>{message}</p>}

      <h3 style={{ fontSize: '0.95rem', margin: '1rem 0 0.5rem' }}>{t('builder.livePreview')}</h3>
      <iframe key={previewUrl} src={previewUrl} title={t('builder.livePreview')}
        style={{ width: '100%', maxWidth: 420, height: 560, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--white)' }} />
    </section>
  );
}
