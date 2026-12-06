'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { useI18n } from '../../../../../components/I18n';

interface Queue { autoPrint: boolean; waiting: number; failed: number; printedToday: number }
interface FailedJob { id: string; orderNumber: number | null; kind: string; attempts: number; lastError: string | null; createdAt: string }
interface Device { id: string; name: string; online: boolean }

/**
 * Printing status. The browser on the till is the printer: every open dashboard
 * page leases the next due check from the server queue and prints it, so this
 * page only reports the queue and lets someone retry what did not print.
 */
export default function PrintersPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const { t } = useI18n();
  const [queue, setQueue] = useState<Queue | null>(null);
  const [failed, setFailed] = useState<FailedJob[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    const q = await apiFetch<Queue>(`/restaurants/${restaurantId}/print/queue`, { token: token() }).catch(() => null);
    if (q) setQueue(q);
    const f = await apiFetch<FailedJob[]>(`/restaurants/${restaurantId}/print/jobs/failed`, { token: token() }).catch(() => []);
    setFailed(f);
    const d = await apiFetch<{ devices: Device[] }>(`/restaurants/${restaurantId}/print/devices`, { token: token() }).catch(() => null);
    setDevices(d?.devices ?? []);
  }, [restaurantId]);

  useEffect(() => { void load(); const id = setInterval(() => { if (!document.hidden) void load(); }, 10000); return () => clearInterval(id); }, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(''); setOkMsg('');
    try { await fn(); setOkMsg(done); await load(); }
    catch (e) { setError(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
    finally { setBusy(false); }
  };

  // The flag is rendered as its own LTR element: inside Arabic text a leading "--" jumps to the wrong end.
  const hint = t('printers.silentHint').split('{f}');
  const tiles = [
    { key: 'waiting', label: t('printers.statWaiting'), value: queue?.waiting ?? 0, color: 'var(--accent-strong)' },
    { key: 'failed', label: t('printers.statFailed'), value: queue?.failed ?? 0, color: 'var(--red-600)' },
    { key: 'printed', label: t('printers.statPrinted'), value: queue?.printedToday ?? 0, color: 'var(--green-600)' },
  ];

  return (
    <main className="wrap" style={{ padding: '1rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{t('printers.title')}</h1>
        <p className="muted small" style={{ margin: '0.25rem 0 0', maxWidth: 620 }}>{t('printers.lead')}</p>
      </div>

      {error && <p role="alert" style={{ color: 'var(--red-600)', fontWeight: 700, marginTop: '0.6rem' }}>{error}</p>}
      {okMsg && <p role="status" style={{ color: 'var(--green-600)', fontWeight: 700, marginTop: '0.6rem' }}>{okMsg}</p>}

      <section className="card" style={{ marginTop: '0.8rem', padding: '0.9rem 1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <strong>{t('printers.queueTitle')}</strong>
          <label className="muted small" style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}>
            <input type="checkbox" checked={queue?.autoPrint ?? true} disabled={busy}
              onChange={(e) => void act(async () => {
                await apiFetch(`/restaurants/${restaurantId}/settings/auto-print`, { method: 'PATCH', token: token(), body: JSON.stringify({ autoPrint: e.target.checked }) });
              }, t('printers.autoSaved'))} />
            {t('printers.autoPrint')}
          </label>
        </div>
        <p className="muted small" style={{ margin: '0.2rem 0 0.6rem' }}>{t('printers.autoHint')}</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.5rem' }}>
          {tiles.map((x) => (
            <div key={x.key} data-testid={`queue-${x.key}`} style={{ border: '1px solid #00000014', borderRadius: 10, padding: '0.6rem 0.7rem' }}>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: x.value > 0 ? x.color : '#555' }}>{x.value}</div>
              <div className="muted small">{x.label}</div>
            </div>
          ))}
        </div>
        <p className="muted small" style={{ margin: '0.7rem 0 0' }} data-testid="kiosk-hint">
          {hint[0]}
          <code dir="ltr" style={{ direction: 'ltr', unicodeBidi: 'isolate', fontFamily: 'ui-monospace, monospace', background: 'var(--black-10)', padding: '0.05rem 0.3rem', borderRadius: 4 }}>--kiosk-printing</code>
          {hint[1] ?? ''}
        </p>
      </section>

      {failed.length > 0 && (
        <section className="card" style={{ marginTop: '0.9rem', padding: '0.9rem 1rem' }}>
          <strong>{t('printers.failedTitle')}</strong>
          <p className="muted small" style={{ margin: '0.2rem 0 0.5rem' }}>{t('printers.failedLead')}</p>
          <div style={{ display: 'grid', gap: '0.4rem' }}>
            {failed.map((j) => (
              <div key={j.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="small">{j.orderNumber ? `#${j.orderNumber}` : j.kind}</span>
                <span className="muted small">{j.lastError}</span>
                <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.6rem', fontSize: '0.78rem', marginInlineStart: 'auto' }} disabled={busy}
                  onClick={() => void act(() => apiFetch(`/restaurants/${restaurantId}/print/jobs/${j.id}/retry`, { method: 'POST', token: token() }), t('printers.retried'))}>
                  {t('printers.retry')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {devices.length > 0 && (
        <details className="card" style={{ marginTop: '0.9rem', padding: '0.9rem 1rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>{t('printers.legacyTitle')}</summary>
          <p className="muted small" style={{ margin: '0.4rem 0 0.5rem' }}>{t('printers.legacyLead')}</p>
          <div style={{ display: 'grid', gap: '0.4rem' }}>
            {devices.map((d) => (
              <div key={d.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="small">{d.name}</span>
                <span className="muted small">{d.online ? t('printers.agentOnline') : t('printers.agentOffline')}</span>
                <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.6rem', fontSize: '0.78rem', marginInlineStart: 'auto' }} disabled={busy}
                  onClick={() => { if (window.confirm(t('printers.removeAsk'))) void act(() => apiFetch(`/restaurants/${restaurantId}/print/devices/${d.id}`, { method: 'DELETE', token: token() }), t('printers.removed')); }}>
                  {t('printers.remove')}
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </main>
  );
}
