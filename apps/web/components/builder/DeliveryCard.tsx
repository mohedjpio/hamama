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
}

/** Owner card: prep time + delivery zones (fee / minimum / ETA). */
export default function DeliveryCard({ restaurantId, token, prepMinutes, onPrepSaved }: Props) {
  const { t } = useI18n();
  const [prep, setPrep] = useState(prepMinutes != null ? String(prepMinutes) : '');
  const [prepMsg, setPrepMsg] = useState('');
  const [zones, setZones] = useState<Zone[]>([]);
  const [newZone, setNewZone] = useState({ name: '', fee: '', minOrder: '', eta: '' });
  const [busy, setBusy] = useState(false);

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

      <h3 style={{ fontSize: '0.98rem', margin: '1rem 0 0.4rem' }}>{t('builder.zones')}</h3>
      {zones.length === 0 && <p className="muted small">{t('builder.zoneEmpty')}</p>}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.4rem' }}>
        {zones.map((z) => (
          <li key={z.id} style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem',
            padding: '0.5rem 0.7rem', borderRadius: 10, background: '#00000008', flexWrap: 'wrap',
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
              <button onClick={() => void deleteZone(z)} className="btn btn-ghost" style={{ padding: '0.3rem 0.7rem', color: '#c0392b' }}>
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
