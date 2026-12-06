'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../I18n';

interface Zone {
  id: string; name: string; fee: string; minOrder: string;
  etaMinutes: number | null; sortOrder: number; isActive: boolean;
}

interface Props {
  restaurantId: string;
  token: () => string;
  prepMinutes: number | null;
  onPrepSaved: (minutes: number | null) => void;
  openingHours: Record<string, [string, string][]> | null;
  onHoursSaved: (hours: Record<string, [string, string][]> | null) => void;
}

const DAY_KEYS = ['0', '1', '2', '3', '4', '5', '6']; // JS weekdays: 0 = Sunday
// 2026-06-07 is a Sunday, so +d lands on weekday d.
const dayLabel = (d: string, tag: string) =>
  new Intl.DateTimeFormat(tag, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 5, 7 + Number(d))));

/** Owner card: prep time + delivery zones (fee / minimum / ETA) + opening hours. */
export default function DeliveryCard({ restaurantId, token, prepMinutes, onPrepSaved, openingHours, onHoursSaved }: Props) {
  const { t, locale } = useI18n();
  const dayTag = locale === 'ar' ? 'ar-EG' : locale === 'fr' ? 'fr-FR' : 'en-US';
  const [prep, setPrep] = useState(prepMinutes != null ? String(prepMinutes) : '');
  const [prepMsg, setPrepMsg] = useState('');
  const [zones, setZones] = useState<Zone[]>([]);
  const [newZone, setNewZone] = useState({ name: '', fee: '', minOrder: '', eta: '' });
  const [busy, setBusy] = useState(false);
  const [hoursOn, setHoursOn] = useState(openingHours != null);
  const [rows, setRows] = useState(() =>
    DAY_KEYS.map((d) => ({
      day: d,
      enabled: (openingHours?.[d]?.length ?? 0) > 0,
      open: openingHours?.[d]?.[0]?.[0] ?? '10:00',
      close: openingHours?.[d]?.[0]?.[1] ?? '23:00',
    })),
  );
  const [hoursMsg, setHoursMsg] = useState('');

  const saveHours = async () => {
    setBusy(true);
    setHoursMsg('');
    try {
      const payload = !hoursOn
        ? null
        : Object.fromEntries(rows.filter((r) => r.enabled).map((r) => [r.day, [[r.open, r.close] as [string, string]]]));
      await apiFetch(`/restaurants/${restaurantId}/settings`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ openingHours: payload }),
      });
      onHoursSaved(payload);
      setHoursMsg(t('builder.hoursSaved'));
    } catch {
      setHoursMsg(t('order.failed'));
    } finally {
      setBusy(false);
    }
  };

  const loadZones = useCallback(async () => {
    setZones(await apiFetch<Zone[]>(`/restaurants/${restaurantId}/delivery-zones`, { token: token() }));
  }, [restaurantId, token]);

  useEffect(() => { void loadZones(); }, [loadZones]);

  const savePrep = async () => {
    setBusy(true);
    setPrepMsg('');
    try {
      const minutes = prep.trim() === '' ? null : Math.max(0, Math.min(360, Number(prep)));
      if (minutes != null && !Number.isFinite(minutes)) return;
      await apiFetch(`/restaurants/${restaurantId}/settings`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ prepMinutes: minutes }),
      });
      onPrepSaved(minutes);
      setPrepMsg(t('builder.prepSaved'));
    } catch {
      setPrepMsg(t('order.failed'));
    } finally {
      setBusy(false);
    }
  };

  const addZone = async () => {
    const name = newZone.name.trim();
    const fee = Number(newZone.fee);
    if (name.length < 2 || !Number.isFinite(fee) || fee < 0) return;
    setBusy(true);
    try {
      await apiFetch(`/restaurants/${restaurantId}/delivery-zones`, {
        method: 'POST', token: token(),
        body: JSON.stringify({
          name,
          fee,
          ...(newZone.minOrder.trim() !== '' ? { minOrder: Number(newZone.minOrder) } : {}),
          ...(newZone.eta.trim() !== '' ? { etaMinutes: Number(newZone.eta) } : {}),
        }),
      });
      setNewZone({ name: '', fee: '', minOrder: '', eta: '' });
      await loadZones();
    } finally {
      setBusy(false);
    }
  };

  const toggleZone = async (z: Zone) => {
    await apiFetch(`/restaurants/${restaurantId}/delivery-zones/${z.id}`, {
      method: 'PATCH', token: token(), body: JSON.stringify({ isActive: !z.isActive }),
    });
    await loadZones();
  };

  const deleteZone = async (z: Zone) => {
    await apiFetch(`/restaurants/${restaurantId}/delivery-zones/${z.id}`, { method: 'DELETE', token: token() });
    await loadZones();
  };

  const numInput = (value: string, onChange: (v: string) => void, placeholder: string) => (
    <input
      value={value} onChange={(e) => onChange(e.target.value)}
      inputMode="decimal" dir="ltr" placeholder={placeholder}
      className="input" style={{ maxWidth: 130 }}
    />
  );

  return (
    <section data-testid="delivery-card" className="card" style={{ marginTop: '1.25rem' }}>
      <h2 style={{ fontSize: '1.1rem', marginBottom: '0.75rem' }}>{t('builder.delivery')}</h2>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <label className="muted small">{t('builder.prepMinutes')}</label>
        {numInput(prep, setPrep, '30')}
        <button onClick={() => void savePrep()} className="btn btn-ghost" style={{ padding: '0.4rem 0.85rem' }} disabled={busy}>
          {t('builder.save')}
        </button>
        {prepMsg && <span className="muted small">{prepMsg}</span>}
      </div>

      <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '0.9rem' }}>
        <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', fontWeight: 600, fontSize: '0.9rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={hoursOn}
            onChange={(e) => {
              const on = e.target.checked;
              setHoursOn(on);
              // Fresh schedule: default every day to open, so saving right away
              // can never accidentally mean "closed all week".
              if (on && rows.every((r) => !r.enabled)) setRows(rows.map((r) => ({ ...r, enabled: true })));
            }} />
          {t('builder.hoursEnable')}
        </label>
        {hoursOn && (
          <div style={{ display: 'grid', gap: '0.35rem', marginTop: '0.6rem' }}>
            {rows.map((r) => (
              <div key={r.day} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', minWidth: 105, cursor: 'pointer' }}>
                  <input type="checkbox" checked={r.enabled}
                    onChange={(e) => setRows(rows.map((x) => (x.day === r.day ? { ...x, enabled: e.target.checked } : x)))} />
                  <span className="small">{dayLabel(r.day, dayTag)}</span>
                </label>
                {r.enabled ? (
                  <>
                    <input type="time" dir="ltr" value={r.open} aria-label={`${dayLabel(r.day, dayTag)} ${t('builder.hoursFrom')}`}
                      onChange={(e) => setRows(rows.map((x) => (x.day === r.day ? { ...x, open: e.target.value } : x)))}
                      style={{ width: 'auto', padding: '0.3rem 0.5rem' }} />
                    <span className="muted small">–</span>
                    <input type="time" dir="ltr" value={r.close} aria-label={`${dayLabel(r.day, dayTag)} ${t('builder.hoursTo')}`}
                      onChange={(e) => setRows(rows.map((x) => (x.day === r.day ? { ...x, close: e.target.value } : x)))}
                      style={{ width: 'auto', padding: '0.3rem 0.5rem' }} />
                    {r.close <= r.open && <span className="muted small">{t('builder.hoursOvernight')}</span>}
                  </>
                ) : (
                  <span className="muted small">{t('builder.hoursClosed')}</span>
                )}
              </div>
            ))}
          </div>
        )}
        <button onClick={() => void saveHours()} className="btn btn-ghost" style={{ padding: '0.4rem 0.85rem', marginTop: '0.6rem' }} disabled={busy}>
          {t('builder.hoursSave')}
        </button>
        {hoursMsg && <span className="muted small" style={{ marginInlineStart: '0.5rem' }}>{hoursMsg}</span>}
      </div>

      <h3 style={{ fontSize: '0.98rem', margin: '1rem 0 0.4rem' }}>{t('builder.zones')}</h3>
      {zones.length === 0 && <p className="muted small">{t('builder.zoneEmpty')}</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.4rem' }}>
        {zones.map((z) => (
          <li key={z.id} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem',
            padding: '0.5rem 0.7rem', borderRadius: 10, background: 'var(--black-08)', flexWrap: 'wrap',
            opacity: z.isActive ? 1 : 0.55,
          }}>
            <span style={{ fontWeight: 700 }}>{z.name}</span>
            <span className="muted small">
              {Number(z.fee)} {t('builder.zoneFee')}{Number(z.minOrder) > 0 ? ` · ${t('builder.zoneMinOrder')}: ${Number(z.minOrder)}` : ''}{z.etaMinutes ? ` · ~${z.etaMinutes} ${t('orders.minutesAgo')}` : ''}
            </span>
            <span style={{ display: 'flex', gap: '0.4rem' }}>
              <button onClick={() => void toggleZone(z)} className="btn btn-ghost" style={{ padding: '0.3rem 0.7rem' }}>
                {z.isActive ? t('builder.hide') : t('builder.show')}
              </button>
              <button onClick={() => void deleteZone(z)} className="btn btn-ghost" style={{ padding: '0.3rem 0.7rem', color: 'var(--red-600)' }}>
                {t('builder.zoneDelete')}
              </button>
            </span>
          </li>
        ))}
      </ul>

      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.7rem' }}>
        <input value={newZone.name} onChange={(e) => setNewZone({ ...newZone, name: e.target.value })}
          placeholder={t('builder.zoneName')} className="input" style={{ maxWidth: 170 }} />
        {numInput(newZone.fee, (v) => setNewZone({ ...newZone, fee: v }), t('builder.zoneFee'))}
        {numInput(newZone.minOrder, (v) => setNewZone({ ...newZone, minOrder: v }), t('builder.zoneMinOrder'))}
        {numInput(newZone.eta, (v) => setNewZone({ ...newZone, eta: v }), t('builder.zoneEta'))}
        <button onClick={() => void addZone()} className="btn btn-primary" style={{ padding: '0.4rem 0.9rem' }} disabled={busy}>
          {t('builder.zoneAdd')}
        </button>
      </div>
      <p className="muted small" style={{ marginTop: '0.35rem' }}>{t('builder.zoneFreeHint')}</p>
    </section>
  );
}
