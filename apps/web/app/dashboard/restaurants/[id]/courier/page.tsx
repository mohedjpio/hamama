'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import { OrderChat } from '../../../../../components/OrderChat';

type CStatus = 'NEW' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
interface CItem { productName: string; variantName: string | null; quantity: number }
interface COrder {
  id: string; orderNumber: number; status: CStatus;
  createdAt: string; courierAssignedAt: string | null;
  customerFirstName: string; customerPhone: string | null;
  customerAddress: string | null; customerNotes: string | null;
  items: CItem[]; amountToCollect: string | null; paid: boolean; currency: string;
  collectedMethod?: string | null;
}

/** The two statuses the courier works; everything else is either waiting or history. */
const WORKABLE: CStatus[] = ['READY', 'OUT_FOR_DELIVERY'];
const WAITING: CStatus[] = ['NEW', 'CONFIRMED', 'PREPARING'];

/** The four ways cash reaches the courier; one of them is required to deliver a cash order. */
const METHODS = ['CASH', 'CARD', 'INSTAPAY', 'EWALLET'] as const;
type Method = (typeof METHODS)[number];

const NEXT: Partial<Record<CStatus, { to: 'OUT_FOR_DELIVERY' | 'COMPLETED'; labelKey: string }>> = {
  READY: { to: 'OUT_FOR_DELIVERY', labelKey: 'courier.startDelivery' },
  OUT_FOR_DELIVERY: { to: 'COMPLETED', labelKey: 'courier.delivered' },
};

/** Each status gets its own colour, so the card tells him where he stands at a glance. */
const STATUS_COLOR: Record<CStatus, string> = {
  NEW: '#a16207', CONFIRMED: '#a16207', PREPARING: '#b45309',
  READY: '#15803d', OUT_FOR_DELIVERY: '#6d28d9', COMPLETED: '#4b5563', CANCELLED: '#b91c1c',
};

type Tab = 'orders' | 'history' | 'profile';

function clock(iso: string, locale: string) {
  return new Date(iso).toLocaleTimeString(locale === 'fr' ? 'fr-FR' : locale === 'en' ? 'en-US' : 'ar-EG', { hour: 'numeric', minute: '2-digit' });
}

export default function CourierPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const [orders, setOrders] = useState<COrder[] | null>(null);
  const [busy, setBusy] = useState('');
  const [chatFor, setChatFor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('orders');
  // His own number and whether the customer may see it. Off by default.
  const [profile, setProfile] = useState({ phone: '', sharePhone: false });
  const [profileMsg, setProfileMsg] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    try {
      setOrders(await apiFetch<COrder[]>(`/restaurants/${restaurantId}/courier/orders`, { token: token() }));
    } catch (e) {
      if ((e as { status?: number }).status === 401) { router.replace('/login'); return; }
      setError(t('courier.failed'));
    }
  }, [restaurantId, router, t]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void (async () => {
      try {
        const p = await apiFetch<{ phone: string | null; sharePhone: boolean }>(
          `/restaurants/${restaurantId}/courier/profile`, { token: token() });
        setProfile({ phone: p.phone ?? '', sharePhone: p.sharePhone });
      } catch { /* the card just stays empty */ }
    })();
  }, [restaurantId]);

  // A courier keeps this page open on his phone: a slow poll is enough, and it
  // stops while the tab is in the background.
  useEffect(() => {
    const poll = setInterval(() => { if (!document.hidden) void load(); }, 20000);
    const onVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  async function move(order: COrder, to: 'OUT_FOR_DELIVERY' | 'COMPLETED', collectedMethod?: Method) {
    setBusy(order.id);
    setError('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/courier/orders/${order.id}/status`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ status: to, ...(collectedMethod ? { collectedMethod } : {}) }),
      });
      await load();
    } catch {
      setError(t('courier.failed'));
    } finally {
      setBusy('');
    }
  }

  async function saveProfile() {
    setSavingProfile(true);
    setProfileMsg('');
    try {
      const p = await apiFetch<{ phone: string | null; sharePhone: boolean }>(
        `/restaurants/${restaurantId}/courier/profile`,
        { method: 'PATCH', token: token(), body: JSON.stringify({ phone: profile.phone.trim(), sharePhone: profile.sharePhone }) });
      setProfile({ phone: p.phone ?? '', sharePhone: p.sharePhone });
      setProfileMsg(t('courier.phoneSaved'));
    } catch {
      setProfileMsg(t('courier.phoneInvalid'));
    } finally {
      setSavingProfile(false);
    }
  }

  const active = (orders ?? []).filter((o) => WORKABLE.includes(o.status));
  const waiting = (orders ?? []).filter((o) => WAITING.includes(o.status));
  const done = (orders ?? []).filter((o) => o.status === 'COMPLETED' || o.status === 'CANCELLED');

  const badge = (status: CStatus) => (
    <span style={{
      color: STATUS_COLOR[status], background: `${STATUS_COLOR[status]}14`, border: `1px solid ${STATUS_COLOR[status]}33`,
      borderRadius: 999, padding: '0.2rem 0.6rem', fontSize: '0.78rem', fontWeight: 800, whiteSpace: 'nowrap',
    }}>{t(`orders.status.${status}`)}</span>
  );

  const card = (o: COrder, withActions: boolean) => {
    const next = NEXT[o.status];
    return (
      <article key={o.id} className="card" style={{ display: 'grid', gap: '0.6rem', borderInlineStart: `4px solid ${STATUS_COLOR[o.status]}` }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
          <strong style={{ fontSize: '1.15rem' }}>#{o.orderNumber}</strong>
          {badge(o.status)}
        </header>

        <div style={{ display: 'grid', gap: '0.35rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '1rem' }}>{o.customerFirstName}</strong>
            {o.courierAssignedAt && <span className="muted small">{clock(o.courierAssignedAt, locale)}</span>}
          </div>
          {o.customerPhone && (
            <a href={`tel:${o.customerPhone}`} dir="ltr" className="btn btn-ghost"
              style={{ padding: '0.6rem 0.8rem', fontSize: '0.95rem', textDecoration: 'none', justifySelf: 'start', minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              📞 {o.customerPhone}
            </a>
          )}
          {o.customerAddress && (
            <p style={{ margin: 0, fontSize: '0.95rem', lineHeight: 1.5 }}>
              <span className="muted small">{t('courier.address')}: </span>{o.customerAddress}
            </p>
          )}
          {o.customerNotes && (
            <p style={{ margin: 0, fontSize: '0.9rem', background: '#b4530914', borderRadius: 10, padding: '0.45rem 0.7rem' }}>
              {t('courier.notes')}: {o.customerNotes}
            </p>
          )}
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: '0.55rem 0 0', borderTop: '1px solid #00000012', display: 'grid', gap: '0.3rem' }}>
          {o.items.map((it, i) => (
            <li key={i} style={{ fontSize: '0.95rem' }}>
              {it.quantity}× {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}
            </li>
          ))}
        </ul>

        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap',
          padding: '0.5rem 0.7rem', borderRadius: 10, background: o.amountToCollect ? '#c14e1d0f' : '#15803d10',
        }}>
          <span style={{ fontSize: '1rem', fontWeight: 800, color: o.amountToCollect ? '#c14e1d' : '#15803d' }}>
            {o.amountToCollect
              ? `${t('courier.collect')}: ${formatPrice(o.amountToCollect, o.currency, locale)}`
              : t('courier.paidOnline')}
          </span>
        </div>

        <button type="button" className="btn btn-ghost"
          style={{ padding: '0.55rem 0.8rem', fontSize: '0.9rem', justifySelf: 'start', minHeight: 44 }}
          onClick={() => setChatFor((cur) => (cur === o.id ? null : o.id))}>
          💬 {t('chat.title')}
        </button>
        {chatFor === o.id && (
          <OrderChat path={`/restaurants/${restaurantId}/courier/orders/${o.id}/chat`} authToken={token} onClose={() => setChatFor(null)} />
        )}

        {withActions && next && next.to === 'COMPLETED' && o.amountToCollect && (
          <>
            <p className="muted small" style={{ margin: 0 }}>{t('courier.collectAs')}</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.45rem' }}>
              {METHODS.map((m) => (
                <button key={m} type="button" className="btn btn-ghost" disabled={busy === o.id}
                  onClick={() => void move(o, 'COMPLETED', m)}
                  style={{ padding: '0.75rem 0.6rem', fontSize: '0.95rem', minHeight: 48, fontWeight: 700 }}>
                  {t(`method.${m}`)}
                </button>
              ))}
            </div>
          </>
        )}
        {withActions && next && !(next.to === 'COMPLETED' && o.amountToCollect) && (
          <button type="button" className="btn btn-primary" disabled={busy === o.id}
            onClick={() => void move(o, next.to)} style={{ width: '100%', padding: '0.85rem', fontSize: '1rem', minHeight: 52, fontWeight: 800 }}>
            {busy === o.id ? '…' : t(next.labelKey)}
          </button>
        )}
      </article>
    );
  };

  return (
    <main className="team courier-main">
      <h1 className="team-title">{t('courier.title')}</h1>
      <p className="muted">{t('courier.lead')}</p>
      {error && <p className="alert-error" role="alert">{error}</p>}

      <nav className="courier-tabs" role="tablist" aria-label={t('courier.title')}>
        {([
          ['orders', `courier.tabOrders`, active.length],
          ['history', `courier.tabHistory`, done.length],
          ['profile', `courier.tabProfile`, null],
        ] as [Tab, string, number | null][]).map(([key, labelKey, count]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => setTab(key)}>
            <span aria-hidden style={{ fontSize: '1.1rem' }}>{key === 'orders' ? '🛵' : key === 'history' ? '🧾' : '👤'}</span>
            <span>{t(labelKey)}{count ? ` (${count})` : ''}</span>
          </button>
        ))}
      </nav>

      {tab === 'orders' && (
        <>
          <section style={{ marginTop: '1rem' }}>
            <h2 style={{ fontSize: '1rem' }}>{t('courier.active')}</h2>
            {orders !== null && active.length === 0 && <p className="muted small">{t('courier.emptyActive')}</p>}
            <div style={{ display: 'grid', gap: '0.8rem', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
              {active.map((o) => card(o, true))}
            </div>
          </section>

          {waiting.length > 0 && (
            <section style={{ marginTop: '1.6rem' }}>
              <h2 style={{ fontSize: '1rem' }}>{t('courier.waiting')}</h2>
              <div style={{ display: 'grid', gap: '0.8rem', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
                {waiting.map((o) => card(o, false))}
              </div>
            </section>
          )}

          {orders !== null && orders.length === 0 && <p className="muted small" style={{ marginTop: '1rem' }}>{t('courier.empty')}</p>}
        </>
      )}

      {tab === 'history' && (
        <section style={{ marginTop: '1rem' }}>
          {done.length === 0 && <p className="muted small">{t('courier.noHistory')}</p>}
          <div style={{ display: 'grid', gap: '0.55rem' }}>
            {done.map((o) => (
              <div key={o.id} style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem',
                padding: '0.7rem 0.85rem', border: '1px solid #00000012', borderInlineStart: `4px solid ${STATUS_COLOR[o.status]}`,
                borderRadius: 12, background: '#fff',
              }}>
                <span style={{ fontSize: '0.95rem' }}>
                  <strong>#{o.orderNumber}</strong> · {o.customerFirstName}
                  {o.customerAddress && <span className="muted small"> · {o.customerAddress}</span>}
                </span>
                {badge(o.status)}
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'profile' && (
        <section className="card" style={{ marginTop: '1rem', display: 'grid', gap: '0.6rem' }}>
          <strong style={{ fontSize: '1rem' }}>{t('courier.myPhone')}</strong>
          <p className="muted small" style={{ margin: 0 }}>{t('courier.myPhoneHint')}</p>
          <input value={profile.phone} dir="ltr" inputMode="tel" placeholder={t('courier.phonePlaceholder')}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
            className="input" style={{ maxWidth: 240, padding: '0.65rem 0.7rem', fontSize: '1rem', minHeight: 46 }}
            aria-label={t('courier.myPhone')} />
          <label className="small" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minHeight: 44 }}>
            <input type="checkbox" checked={profile.sharePhone} style={{ width: 20, height: 20 }}
              onChange={(e) => setProfile({ ...profile, sharePhone: e.target.checked })} />
            {t('courier.sharePhone')}
          </label>
          <button type="button" className="btn btn-primary" disabled={savingProfile}
            onClick={() => void saveProfile()}
            style={{ padding: '0.8rem 1rem', fontSize: '1rem', minHeight: 48, justifySelf: 'start', fontWeight: 800 }}>
            {savingProfile ? '…' : t('courier.savePhone')}
          </button>
          {profileMsg && <span className="muted small">{profileMsg}</span>}
        </section>
      )}
    </main>
  );
}
