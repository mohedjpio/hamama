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
interface Profile {
  name: string | null; phone: string | null; sharePhone: boolean;
  today: { delivered: number; cashCollected: number };
}

/** The two statuses the courier works; everything else is either waiting or history. */
const WORKABLE: CStatus[] = ['READY', 'OUT_FOR_DELIVERY'];
const WAITING: CStatus[] = ['NEW', 'CONFIRMED', 'PREPARING'];

/** The four ways cash reaches the courier; one of them is required to deliver a cash order. */
const METHODS = [
  { key: 'CASH', icon: '💵' }, { key: 'CARD', icon: '💳' },
  { key: 'INSTAPAY', icon: '📱' }, { key: 'EWALLET', icon: '👛' },
] as const;
type Method = (typeof METHODS)[number]['key'];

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
  const [navHidden, setNavHidden] = useState(false);
  const [profile, setProfile] = useState<Profile>({ name: null, phone: null, sharePhone: false, today: { delivered: 0, cashCollected: 0 } });
  const [phoneDraft, setPhoneDraft] = useState('');
  const [profileMsg, setProfileMsg] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    try {
      setOrders(await apiFetch<COrder[]>(`/restaurants/${restaurantId}/courier/orders`, { token: token() }));
    } catch (e) {
      if ((e as { status?: number })?.status === 401) { router.replace('/login'); return; }
      setError(t('courier.failed'));
    }
  }, [restaurantId, router, t]);

  const loadProfile = useCallback(async () => {
    try {
      const p = await apiFetch<Profile>(`/restaurants/${restaurantId}/courier/profile`, { token: token() });
      setProfile(p);
      setPhoneDraft((cur) => (cur === '' ? (p.phone ?? '') : cur));
    } catch { /* the header just stays bare */ }
  }, [restaurantId]);

  useEffect(() => { void load(); void loadProfile(); }, [load, loadProfile]);

  // A courier keeps this page open on his phone: a slow poll is enough, and it
  // stops while the tab is in the background.
  useEffect(() => {
    const poll = setInterval(() => { if (!document.hidden) void load(); }, 20000);
    const onVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  // The bar steps out of the way while he reads down the list, and comes back
  // the moment he scrolls up, so it never sits on top of a card.
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setNavHidden(y > last && y > 90);
      last = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  async function move(order: COrder, to: 'OUT_FOR_DELIVERY' | 'COMPLETED', collectedMethod?: Method) {
    setBusy(order.id);
    setError('');
    try {
      await apiFetch(`/restaurants/${restaurantId}/courier/orders/${order.id}/status`, {
        method: 'PATCH', token: token(), body: JSON.stringify({ status: to, ...(collectedMethod ? { collectedMethod } : {}) }),
      });
      await load();
      await loadProfile();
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
      const p = await apiFetch<Profile>(`/restaurants/${restaurantId}/courier/profile`,
        { method: 'PATCH', token: token(), body: JSON.stringify({ phone: phoneDraft.trim(), sharePhone: profile.sharePhone }) });
      setProfile(p);
      setPhoneDraft(p.phone ?? '');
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
  const currency = orders?.[0]?.currency ?? 'EGP';
  const money = (n: number | string) => formatPrice(String(n), currency, locale);

  const chip = (status: CStatus) => (
    <span className="c-chip" style={{ color: STATUS_COLOR[status], background: `${STATUS_COLOR[status]}12`, borderColor: `${STATUS_COLOR[status]}33` }}>
      <span className="c-dot" style={{ background: STATUS_COLOR[status] }} />
      {t(`orders.status.${status}`)}
    </span>
  );

  const card = (o: COrder, withActions: boolean) => {
    const next = NEXT[o.status];
    return (
      <article key={o.id} className="c-card" style={{ ['--c-status' as string]: STATUS_COLOR[o.status] }}>
        <header className="c-card-head">
          <div>
            <span className="c-num">#{o.orderNumber}</span>
            <span className="c-name">{o.customerFirstName}</span>
          </div>
          {chip(o.status)}
        </header>

        <div className="c-meta">
          {o.customerPhone && (
            <a href={`tel:${o.customerPhone}`} dir="ltr" className="c-call">
              <span aria-hidden>📞</span> {o.customerPhone}
            </a>
          )}
          {o.customerAddress && (
            <p className="c-addr"><span aria-hidden>📍</span> {o.customerAddress}</p>
          )}
          {o.customerNotes && <p className="c-note"><span aria-hidden>📝</span> {o.customerNotes}</p>}
        </div>

        <ul className="c-items">
          {o.items.map((it, i) => (
            <li key={i}><span className="c-qty">{it.quantity}×</span> {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}</li>
          ))}
        </ul>

        <div className={'c-money' + (o.amountToCollect ? ' due' : ' paid')}>
          {o.amountToCollect
            ? <><span className="c-money-label">{t('courier.collect')}</span><strong>{money(o.amountToCollect)}</strong></>
            : <><span className="c-money-label">{t('courier.paidOnline')}</span><strong aria-hidden>✓</strong></>}
        </div>

        <div className="c-actions">
          <button type="button" className="c-btn ghost"
            onClick={() => setChatFor((cur) => (cur === o.id ? null : o.id))}>
            <span aria-hidden>💬</span> {t('chat.title')}
          </button>
          {o.courierAssignedAt && <span className="c-time">{clock(o.courierAssignedAt, locale)}</span>}
        </div>

        {chatFor === o.id && (
          <OrderChat path={`/restaurants/${restaurantId}/courier/orders/${o.id}/chat`} authToken={token} onClose={() => setChatFor(null)} />
        )}

        {withActions && next && next.to === 'COMPLETED' && o.amountToCollect && (
          <div className="c-methods">
            <p className="c-methods-title">{t('courier.collectAs')}</p>
            <div className="c-method-grid">
              {METHODS.map((m) => (
                <button key={m.key} type="button" className="c-method" disabled={busy === o.id}
                  onClick={() => void move(o, 'COMPLETED', m.key)}>
                  <span aria-hidden className="c-method-icon">{m.icon}</span>
                  {t(`method.${m.key}`)}
                </button>
              ))}
            </div>
          </div>
        )}
        {withActions && next && !(next.to === 'COMPLETED' && o.amountToCollect) && (
          <button type="button" className="c-btn primary" disabled={busy === o.id} onClick={() => void move(o, next.to)}>
            {busy === o.id ? '…' : t(next.labelKey)}
          </button>
        )}
      </article>
    );
  };

  return (
    <main className="team courier-main">
      <header className="c-hero">
        <div className="c-hero-top">
          <span className="c-avatar" aria-hidden>{(profile.name ?? '؟').trim().charAt(0)}</span>
          <div>
            <p className="c-hello">{t('courier.hello')}</p>
            <h1 className="c-hero-name">{profile.name ?? t('courier.title')}</h1>
          </div>
        </div>
        <div className="c-stats">
          <div className="c-stat">
            <span className="c-stat-label">{t('courier.deliveredToday')}</span>
            <strong>{profile.today.delivered}</strong>
          </div>
          <div className="c-stat">
            <span className="c-stat-label">{t('courier.cashWithYou')}</span>
            <strong>{money(profile.today.cashCollected)}</strong>
          </div>
        </div>
      </header>

      {error && <p className="alert-error" role="alert">{error}</p>}

      {tab === 'orders' && (
        <>
          <section className="c-section">
            <h2 className="c-section-title">{t('courier.active')} <span className="c-count">{active.length}</span></h2>
            {orders !== null && active.length === 0 && <p className="c-empty">{t('courier.emptyActive')}</p>}
            <div className="c-list">{active.map((o) => card(o, true))}</div>
          </section>

          {waiting.length > 0 && (
            <section className="c-section">
              <h2 className="c-section-title">{t('courier.waiting')} <span className="c-count">{waiting.length}</span></h2>
              <div className="c-list">{waiting.map((o) => card(o, false))}</div>
            </section>
          )}

          {orders !== null && orders.length === 0 && <p className="c-empty">{t('courier.empty')}</p>}
        </>
      )}

      {tab === 'history' && (
        <section className="c-section">
          {done.length === 0 && <p className="c-empty">{t('courier.noHistory')}</p>}
          <div className="c-history">
            {done.map((o) => (
              <div key={o.id} className="c-history-row" style={{ ['--c-status' as string]: STATUS_COLOR[o.status] }}>
                <div>
                  <strong>#{o.orderNumber}</strong> <span className="c-name">{o.customerFirstName}</span>
                  {o.customerAddress && <span className="c-history-addr">{o.customerAddress}</span>}
                </div>
                {chip(o.status)}
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'profile' && (
        <section className="c-section">
          <div className="c-card">
            <h2 className="c-section-title">{t('courier.myPhone')}</h2>
            <p className="c-hint">{t('courier.myPhoneHint')}</p>
            <input value={phoneDraft} dir="ltr" inputMode="tel" placeholder={t('courier.phonePlaceholder')}
              onChange={(e) => setPhoneDraft(e.target.value)} className="c-input" aria-label={t('courier.myPhone')} />
            <label className="c-switch">
              <input type="checkbox" checked={profile.sharePhone}
                onChange={(e) => setProfile({ ...profile, sharePhone: e.target.checked })} />
              <span>{t('courier.sharePhone')}</span>
            </label>
            <button type="button" className="c-btn primary" disabled={savingProfile} onClick={() => void saveProfile()}>
              {savingProfile ? '…' : t('courier.savePhone')}
            </button>
            {profileMsg && <p className="c-hint">{profileMsg}</p>}
          </div>
        </section>
      )}

      <nav className={'courier-tabs' + (navHidden ? ' hidden' : '')} role="tablist" aria-label={t('courier.title')}>
        {([
          ['orders', 'courier.tabOrders', '🛵', active.length],
          ['history', 'courier.tabHistory', '🧾', done.length],
          ['profile', 'courier.tabProfile', '👤', null],
        ] as [Tab, string, string, number | null][]).map(([key, labelKey, icon, count]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => { setTab(key); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <span aria-hidden className="c-tab-icon">{icon}</span>
            <span>{t(labelKey)}{count ? ` (${count})` : ''}</span>
          </button>
        ))}
      </nav>
    </main>
  );
}
