'use client';
import { useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { translate, type Locale } from '../../lib/i18n';

/** Per-product options editor: sizes (variants) and extra groups (modifiers).
 *  Talks to the existing menus API; the dashboard list reloads after edits. */

type Option = { id: string; name: string; priceAdjustment: string };
type Group = {
  id: string; name: string; minSelections: number; maxSelections: number;
  options: Option[];
};
type Attached = { group: Group };
type Variant = { id: string; name: string; price: string };
export type ProductWithOptions = {
  id: string; name: string;
  variants: Variant[];
  modifierGroups: Attached[];
};

export default function ProductOptionsEditor({ restaurantId, product, token, locale, onChanged }: {
  restaurantId: string;
  product: ProductWithOptions;
  token: () => string;
  locale: Locale;
  onChanged: () => void;
}) {
  const t = (k: string) => translate(locale, k);
  const [groups, setGroups] = useState<Group[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [variant, setVariant] = useState({ name: '', price: '' });
  const [attachId, setAttachId] = useState('');
  const [newGroup, setNewGroup] = useState({ name: '', min: '0', max: '1' });
  const [newOptionFor, setNewOptionFor] = useState<Record<string, { name: string; price: string }>>({});

  const loadGroups = () =>
    apiFetch<Group[]>(`/restaurants/${restaurantId}/modifier-groups`, { token: token() })
      .then(setGroups)
      .catch(() => setGroups([]));
  useEffect(() => { void loadGroups(); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [restaurantId]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg('');
    try { await fn(); setMsg(ok); onChanged(); }
    catch (e) { setMsg(e instanceof Error ? e.message : t('errors.GENERIC')); }
    finally { setBusy(false); }
  };

  const attachedIds = new Set(product.modifierGroups.map((mg) => mg.group.id));
  const unattached = groups.filter((g) => !attachedIds.has(g.id));
  const inputStyle = { padding: '0.35rem 0.5rem', fontSize: '0.9rem' } as const;

  return (
    <div style={{ marginTop: '0.6rem', padding: '0.75rem', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg)' }}>
      {/* ---------- sizes / variants ---------- */}
      <h4 style={{ fontSize: '0.95rem', margin: '0 0 0.5rem' }}>{t('builder.variants')}</h4>
      {product.variants.length === 0 && <p className="muted small" style={{ margin: '0 0 0.4rem' }}>{t('builder.noVariants')}</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {product.variants.map((v) => (
          <li key={v.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', padding: '0.2rem 0' }}>
            <span>{v.name}</span>
            <span className="leader" aria-hidden="true" />
            <span className="muted small" style={{ fontVariantNumeric: 'tabular-nums' }}>{v.price}</span>
            <button className="btn btn-ghost" style={{ padding: '0.2rem 0.6rem', fontSize: '0.85rem' }} disabled={busy}
              onClick={() => void run(() => apiFetch(`/restaurants/${restaurantId}/variants/${v.id}`, { method: 'DELETE', token: token() }), t('builder.optionDeleted'))}>
              {t('common.delete')}
            </button>
          </li>
        ))}
      </ul>
      <form style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.4rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!variant.name || !variant.price) return;
          void run(async () => {
            await apiFetch(`/restaurants/${restaurantId}/products/${product.id}/variants`, {
              method: 'POST', token: token(),
              body: JSON.stringify({ name: variant.name, price: Number(variant.price) }),
            });
            setVariant({ name: '', price: '' });
          }, t('builder.optionSaved'));
        }}>
        <input aria-label={t('builder.variantName')} placeholder={`${t('builder.variantName')} (AR)`} value={variant.name}
          onChange={(e) => setVariant({ ...variant, name: e.target.value })} style={inputStyle} required />
        <input aria-label={t('builder.price')} placeholder={t('builder.price')} type="number" step="0.01" min="0" value={variant.price}
          onChange={(e) => setVariant({ ...variant, price: e.target.value })} style={{ ...inputStyle, width: 90 }} required />
        <button className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }} disabled={busy}>{t('builder.addVariant')}</button>
      </form>

      {/* ---------- extra groups ---------- */}
      <h4 style={{ fontSize: '0.95rem', margin: '0.9rem 0 0.5rem' }}>{t('builder.modifierGroups')}</h4>
      {product.modifierGroups.length === 0 && <p className="muted small" style={{ margin: '0 0 0.4rem' }}>{t('builder.noGroups')}</p>}
      {product.modifierGroups.map(({ group: g }) => (
        <div key={g.id} style={{ borderTop: '1px solid var(--border)', paddingTop: '0.45rem', marginTop: '0.45rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <strong>{g.name}</strong>
            <span className="muted small">{g.minSelections > 0 ? t('order.required') : t('order.optional')} · {g.minSelections}–{g.maxSelections}</span>
            <button className="btn btn-ghost" style={{ padding: '0.2rem 0.6rem', fontSize: '0.85rem' }} disabled={busy}
              onClick={() => void run(() => apiFetch(`/restaurants/${restaurantId}/products/${product.id}/modifier-groups/${g.id}`, { method: 'DELETE', token: token() }), t('builder.optionDeleted'))}>
              {t('builder.detachGroup')}
            </button>
          </div>
          <ul style={{ listStyle: 'none', margin: '0.3rem 0 0', padding: 0 }}>
            {g.options.map((o) => (
              <li key={o.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', padding: '0.15rem 0' }}>
                <span>{o.name}</span>
                <span className="leader" aria-hidden="true" />
                <span className="muted small" style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {Number(o.priceAdjustment) > 0 ? `+${o.priceAdjustment}` : o.priceAdjustment}
                </span>
                <button className="btn btn-ghost" style={{ padding: '0.15rem 0.5rem', fontSize: '0.85rem' }} disabled={busy}
                  onClick={() => void run(() => apiFetch(`/restaurants/${restaurantId}/modifier-options/${o.id}`, { method: 'DELETE', token: token() }), t('builder.optionDeleted'))}>
                  {t('common.delete')}
                </button>
              </li>
            ))}
          </ul>
          <form style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.3rem' }}
            onSubmit={(e) => {
              e.preventDefault();
              const f = newOptionFor[g.id];
              if (!f?.name) return;
              void run(async () => {
                await apiFetch(`/restaurants/${restaurantId}/modifier-groups/${g.id}/options`, {
                  method: 'POST', token: token(),
                  body: JSON.stringify({ name: f.name, priceAdjustment: f.price ? Number(f.price) : 0 }),
                });
                setNewOptionFor({ ...newOptionFor, [g.id]: { name: '', price: '' } });
                await loadGroups();
              }, t('builder.optionSaved'));
            }}>
            <input aria-label={t('builder.optionName')} placeholder={`${t('builder.optionName')} (AR)`} value={newOptionFor[g.id]?.name ?? ''}
              onChange={(e) => setNewOptionFor({ ...newOptionFor, [g.id]: { name: e.target.value, price: newOptionFor[g.id]?.price ?? '' } })} style={inputStyle} required />
            <input aria-label={t('builder.priceAdjustment')} placeholder="+0" type="number" step="0.01" value={newOptionFor[g.id]?.price ?? ''}
              onChange={(e) => setNewOptionFor({ ...newOptionFor, [g.id]: { name: newOptionFor[g.id]?.name ?? '', price: e.target.value } })} style={{ ...inputStyle, width: 80 }} />
            <button className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }} disabled={busy}>{t('builder.addOption')}</button>
          </form>
        </div>
      ))}

      {/* attach an existing group */}
      {unattached.length > 0 && (
        <form style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.6rem' }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!attachId) return;
            void run(async () => {
              await apiFetch(`/restaurants/${restaurantId}/products/${product.id}/modifier-groups`, {
                method: 'POST', token: token(), body: JSON.stringify({ groupId: attachId }),
              });
              setAttachId('');
            }, t('builder.optionSaved'));
          }}>
          <select aria-label={t('builder.attachGroup')} value={attachId} onChange={(e) => setAttachId(e.target.value)} style={inputStyle}>
            <option value="">{t('builder.pickGroup')}</option>
            {unattached.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <button className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }} disabled={busy || !attachId}>{t('builder.attachGroup')}</button>
        </form>
      )}

      {/* create a new group (auto-attached to this product) */}
      <form style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.6rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!newGroup.name) return;
          void run(async () => {
            const g = await apiFetch<Group>(`/restaurants/${restaurantId}/modifier-groups`, {
              method: 'POST', token: token(),
              body: JSON.stringify({ name: newGroup.name, minSelections: Number(newGroup.min), maxSelections: Number(newGroup.max) }),
            });
            await apiFetch(`/restaurants/${restaurantId}/products/${product.id}/modifier-groups`, {
              method: 'POST', token: token(), body: JSON.stringify({ groupId: g.id }),
            });
            setNewGroup({ name: '', min: '0', max: '1' });
            await loadGroups();
          }, t('builder.optionSaved'));
        }}>
        <input aria-label={t('builder.newGroup')} placeholder={t('builder.newGroup')} value={newGroup.name}
          onChange={(e) => setNewGroup({ ...newGroup, name: e.target.value })} style={inputStyle} required />
        <input aria-label={t('builder.minSelections')} title={t('builder.minSelections')} type="number" min="0" max="50" value={newGroup.min}
          onChange={(e) => setNewGroup({ ...newGroup, min: e.target.value })} style={{ ...inputStyle, width: 64 }} />
        <input aria-label={t('builder.maxSelections')} title={t('builder.maxSelections')} type="number" min="1" max="50" value={newGroup.max}
          onChange={(e) => setNewGroup({ ...newGroup, max: e.target.value })} style={{ ...inputStyle, width: 64 }} />
        <button className="btn btn-ghost" style={{ padding: '0.35rem 0.8rem', fontSize: '0.9rem' }} disabled={busy}>{t('builder.createGroup')}</button>
      </form>

      {msg && <p className="small" style={{ marginTop: '0.5rem', color: 'var(--accent, #c14e1d)' }}>{msg}</p>}
    </div>
  );
}
