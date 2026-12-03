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

  const active = (orders ?? []).filter((o) => WORKABLE.includes(o.status));
  const waiting = (orders ?? []).filter((o) => WAITING.includes(o.status));
  const done = (orders ?? []).filter((o) => o.status === 'COMPLETED' || o.status === 'CANCELLED');

  const card = (o: COrder, withActions: boolean) => {
    const next = NEXT[o.status];
    return (
      <article key={o.id} className="card" style={{ display: 'grid', gap: '0.55rem' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
          <strong style={{ fontSize: '1.05rem' }}>#{o.orderNumber}</strong>
          <span className="badge">{t(`orders.status.${o.status}`)}</span>
        </header>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem 0.7rem', alignItems: 'center' }}>
          <strong>{o.customerFirstName}</strong>
          {o.customerPhone && (
            <a href={`tel:${o.customerPhone}`} dir="ltr" className="btn btn-ghost"
              style={{ padding: '0.25rem 0.6rem', fontSize: '0.85rem', textDecoration: 'none' }}>
              📞 {o.customerPhone}
            </a>
          )}
        </div>

        {o.customerAddress && (
          <p style={{ margin: 0, fontSize: '0.92rem' }}>
            <span className="muted small">{t('courier.address')}: </span>{o.customerAddress}
          </p>
        )}
        {o.customerNotes && (
          <p style={{ margin: 0, fontSize: '0.86rem', background: '#b4530914', borderRadius: 8, padding: '0.35rem 0.6rem' }}>
            {t('courier.notes')}: {o.customerNotes}
          </p>
        )}

        <ul style={{ listStyle: 'none', margin: 0, padding: '0.5rem 0 0', borderTop: '1px solid #00000012', display: 'grid', gap: '0.25rem' }}>
          {o.items.map((it, i) => (
            <li key={i} style={{ fontSize: '0.9rem' }}>
              {it.quantity}× {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}
            </li>
          ))}
        </ul>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.9rem', fontWeight: o.amountToCollect ? 800 : 500, opacity: o.amountToCollect ? 1 : 0.7 }}>
            {o.amountToCollect
              ? `${t('courier.collect')}: ${formatPrice(o.amountToCollect, o.currency, locale)}`
              : t('courier.paidOnline')}
          </span>
          {o.courierAssignedAt && <span className="muted small">{clock(o.courierAssignedAt, locale)}</span>}
        </div>

        <button type="button" className="btn btn-ghost" style={{ padding: '0.25rem 0.6rem', fontSize: '0.85rem', justifySelf: 'start' }}
          onClick={() => setChatFor((cur) => (cur === o.id ? null : o.id))}>
          💬 {t('chat.title')}
        </button>
        {chatFor === o.id && (
          <OrderChat path={`/restaurants/${restaurantId}/courier/orders/${o.id}/chat`} authToken={token} onClose={() => setChatFor(null)} />
        )}

        {withActions && next && next.to === 'COMPLETED' && o.amountToCollect && (
          <>
            <p className="muted small" style={{ margin: 0 }}>{t('courier.collectAs')}</p>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {METHODS.map((m) => (
                <button key={m} type="button" className="btn btn-ghost" disabled={busy === o.id}
                  onClick={() => void move(o, 'COMPLETED', m)}
                  style={{ flex: '1 1 auto', padding: '0.45rem 0.7rem' }}>
                  {t(`method.${m}`)}
                </button>
              ))}
            </div>
          </>
        )}
        {withActions && next && !(next.to === 'COMPLETED' && o.amountToCollect) && (
          <button type="button" className="btn btn-primary" disabled={busy === o.id}
            onClick={() => void move(o, next.to)} style={{ width: '100%' }}>
            {busy === o.id ? '…' : t(next.labelKey)}
          </button>
        )}
      </article>
    );
  };

  return (
    <main className="team">
      <h1 className="team-title">{t('courier.title')}</h1>
      <p className="muted">{t('courier.lead')}</p>
      {error && <p className="alert-error" role="alert">{error}</p>}

      <section className="card" style={{ marginTop: '1rem' }}>
        <strong style={{ fontSize: '0.95rem' }}>{t('courier.myPhone')}</strong>
        <p className="muted small" style={{ margin: '0.25rem 0 0.6rem' }}>{t('courier.myPhoneHint')}</p>
        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <input value={profile.phone} dir="ltr" inputMode="tel" placeholder={t('courier.phonePlaceholder')}
            onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
            className="input" style={{ maxWidth: 190, padding: '0.4rem 0.6rem', fontSize: '0.9rem' }}
            aria-label={t('courier.myPhone')} />
          <label className="small" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <input type="checkbox" checked={profile.sharePhone}
              onChange={(e) => setProfile({ ...profile, sharePhone: e.target.checked })} />
            {t('courier.sharePhone')}
          </label>
          <button type="button" className="btn btn-primary" disabled={savingProfile}
            onClick={() => void saveProfile()} style={{ padding: '0.4rem 0.9rem' }}>
            {savingProfile ? '…' : t('courier.savePhone')}
          </button>
          {profileMsg && <span className="muted small">{profileMsg}</span>}
        </div>
      </section>

      <section style={{ marginTop: '1.2rem' }}>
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

      {done.length > 0 && (
        <section style={{ marginTop: '1.6rem' }}>
          <h2 style={{ fontSize: '1rem' }}>{t('courier.done')}</h2>
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            {done.map((o) => (
              <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', padding: '0.5rem 0.7rem', border: '1px solid #00000012', borderRadius: 10 }}>
                <span style={{ fontSize: '0.92rem' }}>
                  <strong>#{o.orderNumber}</strong> · {o.customerFirstName}
                  {o.customerAddress && <span className="muted small"> · {o.customerAddress}</span>}
                </span>
                <span className="badge">{t(`orders.status.${o.status}`)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {orders !== null && orders.length === 0 && <p className="muted small" style={{ marginTop: '1rem' }}>{t('courier.empty')}</p>}
    </main>
  );
}
