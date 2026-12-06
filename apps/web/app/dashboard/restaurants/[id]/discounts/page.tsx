'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import DiscountsApplied, { type Report } from '../../../../../components/owner/DiscountsApplied';

interface Preset {
  id: string; name: string; kind: 'AMOUNT' | 'PERCENT'; value: number; isActive: boolean;
  createdByName: string | null; createdAt: string;
}

/**
 * الخصومات: the discounts the shop defined once and the till offers, and every
 * discount actually given with its money. Manager and owner only; the till only
 * reads the active list.
 */
export default function DiscountsPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();

  const [presets, setPresets] = useState<Preset[] | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // the new-preset form
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'AMOUNT' | 'PERCENT'>('PERCENT');
  const [value, setValue] = useState('');

  const loadPresets = useCallback(async () => {
    try { setPresets(await apiFetch<Preset[]>(`/restaurants/${restaurantId}/discount-presets?all=1`, { token: token() })); }
    catch (e) { setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
  }, [restaurantId, t]);

  const loadReport = useCallback(async () => {
    const q = from || to ? `?${from ? `from=${from}` : ''}${from && to ? '&' : ''}${to ? `to=${to}` : ''}` : '';
    try { setReport(await apiFetch<Report>(`/restaurants/${restaurantId}/discounts${q}`, { token: token() })); }
    catch (e) { setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
  }, [restaurantId, from, to, t]);

  useEffect(() => {
    // the shop's own today, not the browser's
    void (async () => {
      await loadPresets();
      await loadReport();
    })();
  }, [loadPresets, loadReport]);
  useEffect(() => {
    if (report?.from) { setToday(report.from); if (!from) setFrom(report.from); if (!to) setTo(report.to); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report?.from]);

  const money = (v: number) => formatPrice(String(v), report?.currency ?? 'EGP', locale);
  const label = (p: { kind: string; value: number }) =>
    p.kind === 'PERCENT' ? `${p.value}%` : money(p.value);

  const create = async () => {
    setBusy(true); setErr('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/discount-presets`, {
        method: 'POST', token: token(),
        body: JSON.stringify({ name: name.trim(), kind, value: Number(value) }),
      });
      setName(''); setValue('');
      await loadPresets();
    } catch (e) { setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
    finally { setBusy(false); }
  };

  const patch = async (id: string, body: Record<string, unknown>) => {
    setBusy(true); setErr('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/discount-presets/${id}`, { method: 'PATCH', token: token(), body: JSON.stringify(body) });
      await loadPresets();
    } catch (e) { setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
    finally { setBusy(false); }
  };

  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
      <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>{t('discounts.title')}</h1>
      <p className="muted small" style={{ margin: '0.2rem 0 0.8rem' }}>{t('discounts.lead')}</p>
      {err && <p role="alert" style={{ color: 'var(--red-600)', fontWeight: 700 }}>{err}</p>}

      {/* 1. the presets */}
      <section className="card" style={{ padding: '0.9rem 1rem' }} data-testid="discount-presets">
        <strong style={{ fontSize: '1.05rem' }}>{t('discounts.presets')}</strong>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.6rem', alignItems: 'center' }}>
          <input className="input" style={{ minWidth: 160, flex: 1 }} maxLength={60} value={name} placeholder={t('discounts.name')}
            aria-label={t('discounts.name')} onChange={(e) => setName(e.target.value)} />
          <select className="input" value={kind} aria-label={t('discounts.kind')} onChange={(e) => setKind(e.target.value as 'AMOUNT' | 'PERCENT')}>
            <option value="PERCENT">{t('discounts.percent')}</option>
            <option value="AMOUNT">{t('discounts.amount')}</option>
          </select>
          <input className="input" style={{ width: 110 }} type="number" min={0} step="0.01" dir="ltr" value={value}
            placeholder={t('discounts.value')} aria-label={t('discounts.value')} onChange={(e) => setValue(e.target.value)} />
          <button type="button" className="btn btn-primary" disabled={busy || name.trim().length < 2 || !(Number(value) > 0)}
            onClick={() => void create()} data-testid="discount-preset-create">
            {t('discounts.newPreset')}
          </button>
        </div>

        {!presets && <p className="muted small" style={{ marginTop: '0.6rem' }}>{t('common.loading')}</p>}
        {presets && presets.length === 0 && <p className="muted small" style={{ marginTop: '0.6rem' }}>{t('discounts.noPresets')}</p>}
        {presets && presets.length > 0 && (
          <ul style={{ listStyle: 'none', margin: '0.7rem 0 0', padding: 0, display: 'grid', gap: '0.4rem' }}>
            {presets.map((p) => (
              <li key={p.id} data-testid={`preset-${p.name}`} style={{
                display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap',
                border: '1px solid #00000014', borderRadius: 10, padding: '0.5rem 0.7rem',
                opacity: p.isActive ? 1 : 0.55,
              }}>
                <strong style={{ minWidth: 120 }}>{p.name}</strong>
                <span style={{ fontWeight: 800, color: 'var(--accent)' }}>{label(p)}</span>
                <span className="muted small" style={{ fontSize: '0.78rem' }}>
                  {p.isActive ? t('discounts.active') : t('discounts.inactive')}
                  {p.createdByName ? ` · ${t('discounts.createdBy')} ${p.createdByName}` : ''}
                </span>
                <span style={{ marginInlineStart: 'auto', display: 'flex', gap: '0.35rem' }}>
                  <button type="button" className="btn btn-ghost" style={{ padding: '0.25rem 0.6rem', fontSize: '0.8rem' }}
                    disabled={busy} onClick={() => void patch(p.id, { isActive: !p.isActive })}
                    data-testid={`preset-toggle-${p.name}`}>
                    {p.isActive ? t('discounts.deactivate') : t('discounts.activate')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <DiscountsApplied
        from={from} to={to} today={today} setFrom={setFrom} setTo={setTo}
        report={report} money={money} t={t} locale={locale}
      />
    </main>
  );
}
