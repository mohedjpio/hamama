'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { API_URL, apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import { OrderChat } from '../../../../../components/OrderChat';

type Status = 'NEW' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
const STATUSES: Status[] = ['NEW', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];
const NEXT_ACTIONS: Record<Status, { to: Status; labelKey: string }[]> = {
  NEW: [{ to: 'CONFIRMED', labelKey: 'orders.confirm' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  CONFIRMED: [{ to: 'PREPARING', labelKey: 'orders.prepare' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  PREPARING: [{ to: 'READY', labelKey: 'orders.ready' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  READY: [{ to: 'OUT_FOR_DELIVERY', labelKey: 'orders.outForDelivery' }, { to: 'COMPLETED', labelKey: 'orders.complete' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  OUT_FOR_DELIVERY: [{ to: 'COMPLETED', labelKey: 'orders.complete' }, { to: 'CANCELLED', labelKey: 'orders.cancel' }],
  COMPLETED: [],
  CANCELLED: [],
};

interface OrderItem {
  id: string; productName: string; variantName: string | null;
  unitPrice: string; quantity: number; lineTotal: string;
  modifiers: { group: string; option: string; priceAdjustment: string }[];
}
interface Order {
  id: string; orderNumber: number; status: Status; type: 'DELIVERY' | 'PICKUP';
  customerName: string; customerPhone: string; customerAddress: string | null; customerNotes: string | null;
  subtotal: string; deliveryFee: string; deliveryZone: string | null;
  courierName: string | null; courierPhone: string | null;
  courierUserId?: string | null; courierAssignedAt?: string | null;
  total: string; currency: string; createdAt: string; items: OrderItem[];
  paymentMethod?: 'CASH' | 'ONLINE';
  collectedMethod?: 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | null;
  paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED';
}

const STATUS_COLORS: Record<Status, string> = {
  NEW: '#c14e1d', CONFIRMED: '#2563eb', PREPARING: '#b45309',
  READY: '#15803d', OUT_FOR_DELIVERY: '#7c3aed', COMPLETED: '#4b5563', CANCELLED: '#9ca3af',
};

interface CourierAccount { userId: string; name: string; email: string }

function CourierEditor({ restaurantId, order, token, couriers, onSaved }: {
  restaurantId: string; order: Order; token: () => string; couriers: CourierAccount[]; onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(order.courierName ?? '');
  const [phone, setPhone] = useState(order.courierPhone ?? '');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  /** Assigning (or clearing) the courier account, separate from the free-text fallback. */
  const assign = async (courierUserId: string | null) => {
    setBusy(true);
    setMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/courier-assignment`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ courierUserId }),
      });
      setMsg(t('orders.courierAssigned'));
      await onSaved();
    } catch (e) {
      setMsg(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const digits = phone.replace(/[^0-9]/g, '');
    if (digits && (digits.length < 8 || digits.length > 15)) { setMsg(t('orders.courierPhoneInvalid')); return; }
    setBusy(true);
    setMsg('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/courier`, {
        method: 'PATCH', token: token(),
        body: JSON.stringify({ name: name.trim() || undefined, phone: phone.trim() || undefined }),
      });
      setMsg(t('orders.courierSaved'));
      await onSaved();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.6rem', padding: '0.5rem 0.6rem', background: '#7c3aed10', borderRadius: 10 }}>
      <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>🛵 {t('orders.courier')}</span>
      {couriers.length > 0 && (
        <select
          aria-label={t('orders.courierAssign')}
          value={order.courierUserId ?? ''}
          disabled={busy}
          onChange={(e) => void assign(e.target.value || null)}
          className="input" style={{ maxWidth: 170, padding: '0.3rem 0.5rem', fontSize: '0.85rem' }}
        >
          <option value="">{t('orders.courierNone')}</option>
          {couriers.map((c) => <option key={c.userId} value={c.userId}>{c.name}</option>)}
        </select>
      )}
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('orders.courierName')} className="input" style={{ maxWidth: 150, padding: '0.3rem 0.55rem', fontSize: '0.85rem' }} />
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t('orders.courierPhone')} dir="ltr" inputMode="tel" className="input" style={{ maxWidth: 150, padding: '0.3rem 0.55rem', fontSize: '0.85rem' }} />
      <button type="button" disabled={busy} onClick={() => void save()} className="btn btn-ghost" style={{ padding: '0.3rem 0.75rem', fontSize: '0.82rem' }}>
        {t('orders.courierSave')}
      </button>
      {msg && <span className="muted small">{msg}</span>}
    </div>
  );
}

function ago(iso: string, t: (k: string) => string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return t('orders.now');
  if (mins < 60) return `${mins} ${t('orders.minutesAgo')}`;
  return `${Math.floor(mins / 60)} ${t('orders.hoursAgo')} ${mins % 60 ? `${mins % 60} ${t('orders.minutesAgo')}` : ''}`.trim();
}

export default function OrdersPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;

  useEffect(() => {
    void (async () => {
      try {
        const mine = await apiFetch<{ role: string; restaurant: { id: string } }[]>('/restaurants', { token: token() });
        const here = mine.find((m) => m.restaurant.id === restaurantId);
        setCanMute(here?.role === 'OWNER' || here?.role === 'MANAGER');
      } catch { setCanMute(false); }
    })();
  }, [restaurantId]);

  const [orders, setOrders] = useState<Order[] | null>(null);
  const [couriers, setCouriers] = useState<CourierAccount[]>([]);
  const [chatFor, setChatFor] = useState<string | null>(null);
  // Muting one side of a thread is a manager-and-up action; the API refuses the rest.
  const [canMute, setCanMute] = useState(false);
  const [filter, setFilter] = useState<Status | 'ALL'>('ALL');
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState('');
  // ids that arrived after the first load of the current filter: they slide in highlighted
  const known = useRef<{ filter: string; ids: Set<string> } | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    try {
      const q = filter === 'ALL' ? '' : `?status=${filter}`;
      const data = await apiFetch<Order[]>(`/restaurants/${restaurantId}/orders${q}`, { token: token() });
      const prev = known.current;
      if (prev && prev.filter === filter) {
        const added = data.filter((o) => !prev.ids.has(o.id)).map((o) => o.id);
        if (added.length) setFresh((f) => new Set([...f, ...added]));
      } else {
        setFresh(new Set());
      }
      known.current = { filter, ids: new Set(data.map((o) => o.id)) };
      setOrders(data);
      setError('');
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 401) { router.replace('/login'); return; }
      setError((e as Error).message);
    }
  }, [filter, restaurantId, router]);

  useEffect(() => { void load(); }, [load]);
  // Courier accounts for the assignment picker; a restaurant without any just keeps the free-text fields.
  useEffect(() => {
    apiFetch<CourierAccount[]>(`/restaurants/${restaurantId}/couriers`, { token: token() })
      .then((list) => setCouriers(list))
      .catch(() => setCouriers([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);
  // Live order push: SSE stream (fetch reader, since EventSource cannot send
  // the Authorization header). On a new order: chime, toast, reload. The 20s
  // poll below stays as the fallback if the stream drops.
  useEffect(() => {
    const ctrl = new AbortController();
    let toastTimer: ReturnType<typeof setTimeout> | undefined;
    const chime = () => {
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const notes = [880, 1174.66];
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine'; osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
          gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.5);
          osc.connect(gain).connect(ctx.destination);
          osc.start(ctx.currentTime + i * 0.18); osc.stop(ctx.currentTime + i * 0.18 + 0.55);
        });
        setTimeout(() => void ctx.close(), 1500);
      } catch { /* audio blocked until a user gesture - toast still shows */ }
    };
    (async () => {
      try {
        const res = await fetch(`${API_URL}/restaurants/${restaurantId}/orders/stream`, {
          headers: { authorization: `Bearer ${token()}` }, signal: ctrl.signal,
        });
        if (!res.ok || !res.body) return;
        setLive(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let sep: number;
          while ((sep = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, sep); buf = buf.slice(sep + 2);
            const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'));
            if (!dataLine) continue;
            const isNew = chunk.includes('event: new-order');
            const isStatus = chunk.includes('event: order-status');
            if (!isNew && !isStatus) continue;
            try {
              const evt = JSON.parse(dataLine.slice(5).trim()) as { orderNumber?: number; customerName?: string; status?: Status };
              if (!evt.orderNumber) continue;
              let text = '';
              if (isNew) text = `${t('orders.newOrderFrom')} ${evt.customerName ?? ''} · #${evt.orderNumber}`.trim();
              else if (evt.status === 'READY') text = `${t('orders.orderReady')} · #${evt.orderNumber}`;
              if (text) {
                chime();
                setToast(text);
                clearTimeout(toastTimer);
                toastTimer = setTimeout(() => setToast(''), 8000);
              }
              void load();
            } catch { /* malformed event - ignore */ }
          }
        }
      } catch { /* aborted on unmount, or stream failed - polling covers us */ }
      finally { setLive(false); }
    })();
    return () => { ctrl.abort(); clearTimeout(toastTimer); };
  }, [restaurantId]);

  // Poll for new orders every 20s; paused when the tab is hidden.
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) void load(); }, 20000);
    return () => clearInterval(id);
  }, [load]);

  const act = async (order: Order, to: Status) => {
    setBusyId(order.id);
    try {
      await apiFetch(`/restaurants/${restaurantId}/orders/${order.id}/status`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ status: to }),
      });
      await load();
    } finally {
      setBusyId('');
    }
  };

  // Newest actionable first: NEW on top, then by time; done/cancelled sink.
  const sorted = [...(orders ?? [])].sort((a, b) => {
    const rank = (s: Status) => (s === 'NEW' ? 0 : s === 'COMPLETED' || s === 'CANCELLED' ? 2 : 1);
    return rank(a.status) - rank(b.status) || b.createdAt.localeCompare(a.createdAt);
  });
  const newCount = (orders ?? []).filter((o) => o.status === 'NEW').length;

  return (
    <>
      {toast && (
        <div role="status" style={{ position: 'fixed', top: '4rem', insetInline: 0, marginInline: 'auto', width: 'fit-content', maxWidth: '92vw', background: '#15803d', color: '#fff', padding: '0.6rem 1.1rem', borderRadius: 12, fontWeight: 700, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', zIndex: 60 }}>
          {toast}
        </div>
      )}
      <main style={{ maxWidth: 760, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 800 }}>
            {t('orders.title')}
            {newCount > 0 && (
              <span style={{ background: '#c14e1d', color: '#fff', borderRadius: 999, fontSize: '0.8rem', padding: '0.15rem 0.6rem', marginInlineStart: '0.5rem', verticalAlign: 'middle' }}>
                {newCount} {t('orders.newBadge')}
              </span>
            )}
          </h1>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            {live && (
              <span title={t('orders.live')} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', color: '#15803d', fontWeight: 700 }}>
                <span style={{ width: 8, height: 8, borderRadius: 999, background: '#16a34a', display: 'inline-block' }} />
                {t('orders.live')}
              </span>
            )}
            <button type="button" onClick={() => void load()} style={ghostBtn}>{t('orders.refresh')}</button>
            <a href={`/dashboard/restaurants/${restaurantId}`} style={{ ...ghostBtn, textDecoration: 'none' }}>{t('orders.backToBuilder')}</a>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.9rem', flexWrap: 'wrap' }}>
          {(['ALL', ...STATUSES] as const).map((s) => (
            <button key={s} type="button" onClick={() => setFilter(s)} style={{
              padding: '0.35rem 0.8rem', borderRadius: 999, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 700,
              border: `1.5px solid ${filter === s ? '#c14e1d' : '#00000022'}`,
              background: filter === s ? '#c14e1d14' : 'transparent', color: 'inherit',
            }}>
              {s === 'ALL' ? t('orders.filterAll') : t(`orders.status.${s}`)}
            </button>
          ))}
        </div>

        {error && <p role="alert" style={{ color: '#c0392b', marginTop: '1rem' }}>{error}</p>}
        {orders && sorted.length === 0 && <p style={{ opacity: 0.6, marginTop: '2rem', textAlign: 'center' }}>{t('orders.empty')}</p>}

        <div style={{ display: 'grid', gap: '0.8rem', marginTop: '1rem' }}>
          {sorted.map((o, oi) => (
            <article key={o.id} className={'o-order' + (fresh.has(o.id) ? ' o-order-new' : '')} style={{
              '--i': Math.min(oi, 8),
              background: 'var(--card, #fff)', borderRadius: 14, padding: '1rem',
              boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
              borderInlineStart: `4px solid ${STATUS_COLORS[o.status]}`,
            } as React.CSSProperties}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.55rem' }}>
                  <strong style={{ fontSize: '1.15rem' }}>#{o.orderNumber}</strong>
                  <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>{ago(o.createdAt, t)}</span>
                  <span style={{ fontSize: '0.8rem', background: '#00000010', borderRadius: 6, padding: '0.1rem 0.5rem' }}>
                    {t(o.type === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup')}{o.deliveryZone ? ` · ${o.deliveryZone}` : ''}
                  </span>
                  {o.paymentMethod === 'ONLINE' && (
                    <span style={{
                      fontSize: '0.78rem', borderRadius: 6, padding: '0.1rem 0.5rem', fontWeight: 800,
                      background: o.paymentStatus === 'PAID' ? '#1e84491c' : o.paymentStatus === 'FAILED' ? '#c0392b1c' : '#b9770e1c',
                      color: o.paymentStatus === 'PAID' ? '#1e8449' : o.paymentStatus === 'FAILED' ? '#c0392b' : '#b9770e',
                    }}>
                      {t('orders.payOnline')} · {t(`orders.pay.${o.paymentStatus ?? 'UNPAID'}`)}
                    </span>
                  )}
                  {o.paymentMethod === 'CASH' && (
                    <span style={{ fontSize: '0.78rem', background: '#00000010', borderRadius: 6, padding: '0.1rem 0.5rem', fontWeight: 700, opacity: 0.75 }}>
                      {t('orders.payCash')}
                    </span>
                  )}
                </div>
                <span style={{ color: STATUS_COLORS[o.status], fontWeight: 800, fontSize: '0.85rem' }}>
                  {t(`orders.status.${o.status}`)}
                </span>
              </div>

              <div style={{ marginTop: '0.6rem', fontSize: '0.92rem' }}>
                <strong>{o.customerName}</strong>{' '}
                <a href={`tel:${o.customerPhone}`} dir="ltr" style={{ color: '#c14e1d', fontWeight: 700, textDecoration: 'none' }}>
                  {o.customerPhone}
                </a>
                {o.customerAddress && <p style={{ margin: '0.2rem 0 0', opacity: 0.85 }}>{o.customerAddress}</p>}
                {o.customerNotes && (
                  <p style={{ margin: '0.3rem 0 0', fontSize: '0.84rem', background: '#b4530914', borderRadius: 8, padding: '0.35rem 0.6rem' }}>
                    {t('orders.notes')}: {o.customerNotes}
                  </p>
                )}
              </div>

              <ul style={{ listStyle: 'none', margin: '0.7rem 0 0', padding: '0.6rem 0 0', borderTop: '1px solid #00000012', display: 'grid', gap: '0.3rem' }}>
                {o.items.map((it) => (
                  <li key={it.id} style={{ fontSize: '0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                      <span>{it.quantity}× {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}</span>
                      <span style={{ opacity: 0.75 }}>{formatPrice(it.lineTotal, o.currency, locale)}</span>
                    </div>
                    {it.modifiers.map((m, i) => (
                      <p key={i} style={{ fontSize: '0.78rem', opacity: 0.6, margin: '0.1rem 0 0 1rem' }}>+ {m.group}: {m.option}</p>
                    ))}
                  </li>
                ))}
              </ul>

              {o.collectedMethod && (
                <p style={{ margin: '0.5rem 0 0', fontSize: '0.82rem', fontWeight: 700, color: '#15803d' }}>
                  ✓ {t('orders.collected')}: {t(`method.${o.collectedMethod}`)}
                </p>
              )}

              {o.type === 'DELIVERY' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                <CourierEditor restaurantId={restaurantId} order={o} token={token} couriers={couriers} onSaved={load} />
              )}

              {o.courierUserId && (
                <>
                  <button type="button" className="btn btn-ghost" style={{ marginTop: '0.5rem', padding: '0.25rem 0.6rem', fontSize: '0.85rem' }}
                    onClick={() => setChatFor((cur) => (cur === o.id ? null : o.id))}>
                    💬 {t('chat.title')}
                  </button>
                  {chatFor === o.id && (
                    <OrderChat path={`/restaurants/${restaurantId}/orders/${o.id}/chat`} authToken={token}
                      mutePath={canMute ? `/restaurants/${restaurantId}/orders/${o.id}/chat/mute` : undefined}
                      onClose={() => setChatFor(null)} />
                  )}
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.7rem', gap: '0.6rem', flexWrap: 'wrap' }}>
                <div>
                  {o.type === 'DELIVERY' && Number(o.deliveryFee) > 0 && (
                    <p style={{ margin: 0, fontSize: '0.78rem', opacity: 0.65 }}>
                      {t('orders.deliveryFee')}: {formatPrice(o.deliveryFee, o.currency, locale)}
                    </p>
                  )}
                  <strong>{t('orders.total')}: {formatPrice(o.total, o.currency, locale)}</strong>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {NEXT_ACTIONS[o.status].map((a) => (
                    <button key={a.to} type="button" disabled={busyId === o.id} onClick={() => void act(o, a.to)} style={{
                      padding: '0.45rem 0.95rem', borderRadius: 9, cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem',
                      border: a.to === 'CANCELLED' ? '1.5px solid #c0392b55' : 'none',
                      background: a.to === 'CANCELLED' ? 'transparent' : '#c14e1d',
                      color: a.to === 'CANCELLED' ? '#c0392b' : '#fff',
                      opacity: busyId === o.id ? 0.6 : 1,
                    }}>
                      {t(a.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>
    </>
  );
}

const ghostBtn: React.CSSProperties = {
  padding: '0.4rem 0.9rem', borderRadius: 9, border: '1.5px solid #00000022',
  background: 'transparent', cursor: 'pointer', fontWeight: 700, fontSize: '0.85rem', color: 'inherit',
};
