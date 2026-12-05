'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { chime, readOrderStream } from '../../../../../lib/order-stream';
import { useI18n } from '../../../../../components/I18n';

type KStatus = 'CONFIRMED' | 'PREPARING' | 'READY';
interface KItem { id: string; name: string; variant: string | null; quantity: number; modifiers: { group: string; option: string }[] }
interface KOrder { id: string; orderNumber: number; status: KStatus; type: 'DELIVERY' | 'PICKUP'; notes: string | null; createdAt: string; editedAt?: string | null; items: KItem[] }

function minutesSince(iso: string, now: number) { return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000)); }

export default function KitchenPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const [orders, setOrders] = useState<KOrder[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState('');
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [sound, setSound] = useState(false);
  const [flash, setFlash] = useState('');
  const audio = useRef<AudioContext | null>(null);
  const soundRef = useRef(false);
  const known = useRef<Set<string> | null>(null);
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<KOrder[]>(`/restaurants/${restaurantId}/orders?limit=100`, { token: token() });
      const prev = known.current;
      const added = prev ? data.filter((o) => !prev.has(o.id) && o.status === 'CONFIRMED').map((o) => o.id) : [];
      known.current = new Set(data.map((o) => o.id));
      if (added.length) {
        setFresh((f) => new Set([...f, ...added]));
        setFlash(`${t('kitchen.newTicket')} #${data.find((o) => o.id === added[0])?.orderNumber ?? ''}`);
        if (soundRef.current && audio.current) chime(audio.current);
        setTimeout(() => setFlash(''), 6000);
      }
      setOrders(data);
      setLoaded(true);
    } catch (e) {
      if ((e as { status?: number }).status === 401) router.replace('/login');
    }
  }, [restaurantId, router, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => { setNow(Date.now()); }, 30000);
    const poll = setInterval(() => { if (!document.hidden) void load(); }, 20000);
    return () => { clearInterval(id); clearInterval(poll); };
  }, [load]);

  // Live push. The kitchen stream only carries PII-free status events.
  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        await readOrderStream(restaurantId, token(), ctrl.signal, {
          onOpen: () => setLive(true),
          onStatus: () => { void load(); },
        });
      } catch { /* aborted or dropped: polling covers it */ }
      finally { setLive(false); }
    })();
    return () => ctrl.abort();
  }, [restaurantId, load]);

  const enableSound = () => {
    if (soundRef.current) { soundRef.current = false; setSound(false); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio.current = audio.current ?? new Ctx();
    void audio.current.resume();
    soundRef.current = true; setSound(true);
    chime(audio.current);
  };

  const act = async (o: KOrder, to: 'PREPARING' | 'READY') => {
    setBusy(o.id);
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${o.id}/status`, { method: 'PATCH', token: token(), body: JSON.stringify({ status: to }) });
      setFresh((f) => { const n = new Set(f); n.delete(o.id); return n; });
      await load();
    } finally { setBusy(''); }
  };

  const col = (s: KStatus) => orders.filter((o) => o.status === s);
  const columns: { s: KStatus; title: string; empty: string }[] = [
    { s: 'CONFIRMED', title: t('kitchen.colNew'), empty: t('kitchen.emptyNew') },
    { s: 'PREPARING', title: t('kitchen.colPreparing'), empty: t('kitchen.emptyPreparing') },
    { s: 'READY', title: t('kitchen.colReady'), empty: t('kitchen.emptyReady') },
  ];

  return (
    <main className="kitchen" aria-label={t('kitchen.title')}>
      <div className="kitchen-bar">
        <span className={'kitchen-live' + (live ? ' on' : '')} role="status">
          <i aria-hidden="true" />{live ? t('kitchen.live') : t('kitchen.offline')}
        </span>
        <button type="button" className={'kitchen-sound' + (sound ? ' on' : '')} onClick={enableSound} aria-pressed={sound}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H2v6h4l5 4V5z" />{sound ? <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" /> : <path d="m22 9-6 6m0-6 6 6" />}
          </svg>
          {sound ? t('kitchen.soundOn') : t('kitchen.soundOff')}
        </button>
      </div>
      {flash && <div className="kitchen-flash" role="status">{flash}</div>}
      <div className="kitchen-cols">
        {columns.map(({ s, title, empty }) => (
          <div className={'kitchen-col kc-' + s.toLowerCase()} key={s}>
            <h2 className="kitchen-col-title">{title}<span className="kitchen-count">{col(s).length}</span></h2>
            {loaded && col(s).length === 0 && <p className="kitchen-empty">{empty}</p>}
            {col(s).map((o, i) => {
              const mins = minutesSince(o.createdAt, now);
              return (
                <article key={o.id} className={'ticket' + (fresh.has(o.id) ? ' fresh' : '') + (mins >= 15 && s !== 'READY' ? ' late' : '')} style={{ '--i': i } as React.CSSProperties}>
                  <header className="ticket-head">
                    <strong className="ticket-no">#{o.orderNumber}</strong>
                    <span className="ticket-type">{o.type === 'PICKUP' ? t('kitchen.pickup') : t('kitchen.delivery')}</span>
                    <span className="ticket-age">{mins} {t('kitchen.min')}</span>
                  </header>
                  <ul className="ticket-items">
                    {o.items.map((it) => (
                      <li key={it.id}>
                        <span className="ticket-qty">{it.quantity}×</span>
                        <span>
                          {it.name}{it.variant ? ` (${it.variant})` : ''}
                          {Array.isArray(it.modifiers) && it.modifiers.length > 0 && (
                            <small className="ticket-mods">{it.modifiers.map((m) => m.option).join(' · ')}</small>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {o.editedAt && <p className="ticket-notes" data-testid="kitchen-edited"><b>✎ {t('orders.editedBadge')}</b></p>}
                  {o.notes && <p className="ticket-notes"><b>{t('kitchen.notes')}:</b> {o.notes}</p>}
                  {s === 'CONFIRMED' && <button type="button" className="btn btn-primary ticket-btn" disabled={busy === o.id} onClick={() => act(o, 'PREPARING')}>{t('kitchen.start')}</button>}
                  {s === 'PREPARING' && <button type="button" className="btn btn-primary ticket-btn ready" disabled={busy === o.id} onClick={() => act(o, 'READY')}>{t('kitchen.done')}</button>}
                </article>
              );
            })}
          </div>
        ))}
      </div>
    </main>
  );
}
