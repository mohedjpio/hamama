'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch, API_URL } from '../../../../../lib/api';
import { CourierAvatar } from '../../../../../components/CourierCharts';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import { OrderChat } from '../../../../../components/OrderChat';

type CStatus = 'NEW' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
interface CItem { productName: string; variantName: string | null; quantity: number }
interface Timeline { assignedAt: string | null; readyAt: string | null; pickedUpAt: string | null; deliveredAt: string | null }
interface COrder {
  id: string; orderNumber: number; status: CStatus;
  createdAt: string; courierAssignedAt: string | null;
  customerFirstName: string; customerPhone: string | null;
  customerAddress: string | null; customerNotes: string | null;
  items: CItem[]; amountToCollect: string | null; paid: boolean; currency: string;
  collectedMethod?: string | null;
  timeline?: Timeline;
}
interface Profile {
  name: string | null; phone: string | null; sharePhone: boolean; photoUrl?: string | null;
  today: { delivered: number; cashCollected: number };
}

const WORKABLE: CStatus[] = ['READY', 'OUT_FOR_DELIVERY'];
const WAITING: CStatus[] = ['NEW', 'CONFIRMED', 'PREPARING'];

const METHODS = [
  { key: 'CASH', icon: 'cash' }, { key: 'CARD', icon: 'card' },
  { key: 'INSTAPAY', icon: 'transfer' }, { key: 'EWALLET', icon: 'wallet' },
] as const;
type Method = (typeof METHODS)[number]['key'];

const NEXT: Partial<Record<CStatus, { to: 'OUT_FOR_DELIVERY' | 'COMPLETED'; labelKey: string }>> = {
  READY: { to: 'OUT_FOR_DELIVERY', labelKey: 'courier.startDelivery' },
  OUT_FOR_DELIVERY: { to: 'COMPLETED', labelKey: 'courier.delivered' },
};

const STATUS_COLOR: Record<CStatus, string> = {
  NEW: '#a16207', CONFIRMED: '#a16207', PREPARING: 'var(--amber-700)',
  READY: 'var(--green-600)', OUT_FOR_DELIVERY: 'var(--accent)', COMPLETED: 'var(--gray-600)', CANCELLED: '#b91c1c',
};

type Tab = 'orders' | 'history' | 'profile';

/** One icon set, drawn here rather than borrowed, so it renders everywhere. */
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const p: Record<string, string> = {
    phone: 'M6.6 3.5 9 3.9l1 3.2-1.9 1.5a12 12 0 0 0 5.3 5.3l1.5-1.9 3.2 1 .4 2.4c.1.9-.6 1.7-1.5 1.8C10.6 18 6 13.4 4.8 5c-.1-.9.7-1.6 1.8-1.5Z',
    pin: 'M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Zm0-8.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z',
    note: 'M6 3h9l4 4v14H6Zm8 1.5V8h3.5M9 12h7M9 16h5',
    chat: 'M4 5h16v11H9l-5 4Z',
    cash: 'M3 7h18v10H3Zm9 2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM6 10v4M18 10v4',
    card: 'M3 6h18v12H3Zm0 4h18M6.5 15h3',
    transfer: 'M7 4v12m0 0-3-3m3 3 3-3M17 20V8m0 0-3 3m3-3 3 3',
    wallet: 'M4 7h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4Zm0 0V6a2 2 0 0 1 2-2h9M16 13h2',
    scooter: 'M5 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 16h6l3-7h3M9 9h4',
    receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2Zm3 5h6M9 12h6',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9c0-3.3 3.1-6 7-6s7 2.7 7 6',
    refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4',
    chevron: 'm9 6 6 6-6 6',
    home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4Z',
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      <path d={p[name] ?? ''} />
    </svg>
  );
}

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
  const [profile, setProfile] = useState<Profile>({ name: null, phone: null, sharePhone: false, today: { delivered: 0, cashCollected: 0 } });
  const [phoneDraft, setPhoneDraft] = useState('');
  const [profileMsg, setProfileMsg] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const uploadPhoto = async (file: File | undefined) => {
    if (!file) return;
    setProfileMsg('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setProfileMsg(t('courier.photoType')); return; }
    if (file.size > 2 * 1024 * 1024) { setProfileMsg(t('courier.photoSize')); return; }
    setPhotoBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${API_URL}/restaurants/${restaurantId}/courier/photo`, { method: 'POST', headers: { authorization: `Bearer ${token()}` }, body: fd });
      if (!res.ok) throw new Error(String(res.status));
      const j = await res.json() as { photoUrl: string | null };
      setProfile((p) => ({ ...p, photoUrl: j.photoUrl }));
      setProfileMsg(t('courier.photoSaved'));
    } catch { setProfileMsg(t('courier.photoFailed')); }
    finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => {
    setPhotoBusy(true);
    try {
      await apiFetch(`/restaurants/${restaurantId}/courier/photo`, { method: 'DELETE', token: token() });
      await loadProfile();
      setProfileMsg(t('courier.photoRemoved'));
    } catch { setProfileMsg(t('courier.photoFailed')); }
    finally { setPhotoBusy(false); }
  };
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

  /** Ready, picked up, on the road, delivered: the line he reads at a glance. */
  const timeline = (o: COrder) => {
    const tl = o.timeline;
    const steps: { key: string; labelKey: string; at: string | null }[] = [
      { key: 'ready', labelKey: 'courier.stepReady', at: tl?.readyAt ?? null },
      { key: 'picked', labelKey: 'courier.stepPickedUp', at: tl?.pickedUpAt ?? null },
      // Being on the road is a state, not a moment: it turns current once he has
      // picked the order up, and only the delivery itself carries a time.
      { key: 'road', labelKey: 'courier.stepOnTheRoad', at: null },
      { key: 'delivered', labelKey: 'courier.stepDelivered', at: tl?.deliveredAt ?? null },
    ];
    const currentIndex = steps.findIndex((s) => !s.at);
    return (
      <ol className="c-timeline">
        {steps.map((s, i) => {
          const state = s.at ? 'done' : i === currentIndex ? 'now' : 'todo';
          return (
            <li key={s.key} className={`c-step ${state}`}>
              <span className="c-step-mark" aria-hidden>{state === 'done' ? '✓' : ''}</span>
              <span className="c-step-body">
                <span className="c-step-label">{t(s.labelKey)}</span>
                {s.at && <span className="c-step-time">{clock(s.at, locale)}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    );
  };

  const route = (o: COrder) => {
    const picked = !!o.timeline?.pickedUpAt;
    return (
      <div className="c-route" aria-hidden>
        <span className="c-route-pin"><Icon name="pin" size={16} /></span>
        <span className="c-route-line">
          <span className={'c-route-scooter' + (picked ? ' moving' : '')}><Icon name="scooter" size={18} /></span>
        </span>
        <span className="c-route-pin"><Icon name="home" size={16} /></span>
      </div>
    );
  };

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

        {o.customerAddress && route(o)}

        <div className="c-meta">
          {o.customerPhone && (
            <a href={`tel:${o.customerPhone}`} dir="ltr" className="c-call">
              <Icon name="phone" size={17} /> {o.customerPhone}
            </a>
          )}
          {o.customerAddress && <p className="c-addr"><Icon name="pin" size={16} /> {o.customerAddress}</p>}
          {o.customerNotes && <p className="c-note"><Icon name="note" size={16} /> {o.customerNotes}</p>}
        </div>

        <ul className="c-items">
          {o.items.map((it, i) => (
            <li key={i}><span className="c-qty">{it.quantity}×</span> {it.productName}{it.variantName ? ` · ${it.variantName}` : ''}</li>
          ))}
        </ul>

        {withActions && timeline(o)}

        {withActions && next && (
          <div className="c-next" data-testid="courier-next-step" role="note">
            <span className="c-next-n">{next.to === 'OUT_FOR_DELIVERY' ? '1/2' : '2/2'}</span>
            <span>{next.to === 'OUT_FOR_DELIVERY'
              ? t('courier.nextPickup')
              : o.amountToCollect ? t('courier.nextDeliverCash') : t('courier.nextDeliverPaid')}</span>
          </div>
        )}

        <div className={'c-money' + (o.amountToCollect ? ' due' : ' paid')}>
          {o.amountToCollect
            ? <><span className="c-money-label">{t('courier.collect')}</span><strong>{money(o.amountToCollect)}</strong></>
            : <><span className="c-money-label">{t('courier.paidOnline')}</span><strong>✓</strong></>}
        </div>

        <div className="c-actions">
          <button type="button" className="c-btn ghost" onClick={() => setChatFor((cur) => (cur === o.id ? null : o.id))}>
            <Icon name="chat" size={17} /> {t('chat.title')}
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
                  <Icon name={m.icon} size={22} />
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
      <header className="c-top">
        <CourierAvatar name={profile.name ?? '؟'} photoUrl={profile.photoUrl} size={46} />
        <div className="c-top-text">
          <p className="c-hello">{t('courier.hello')}</p>
          <h1 className="c-hero-name">{profile.name ?? t('courier.title')}</h1>
        </div>
        <button type="button" className="c-icon-btn" aria-label={t('courier.refresh')}
          onClick={() => { void load(); void loadProfile(); }}>
          <Icon name="refresh" size={19} />
        </button>
      </header>

      <nav className="courier-tabs" role="tablist" aria-label={t('courier.title')}>
        {([
          ['orders', 'courier.tabOrders', 'scooter', active.length],
          ['history', 'courier.tabHistory', 'receipt', done.length],
          ['profile', 'courier.tabProfile', 'user', null],
        ] as [Tab, string, string, number | null][]).map(([key, labelKey, icon, count]) => (
          <button key={key} role="tab" aria-selected={tab === key} type="button"
            onClick={() => { setTab(key); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <Icon name={icon} size={21} />
            <span>{t(labelKey)}{count ? ` (${count})` : ''}</span>
          </button>
        ))}
      </nav>

      <section className="c-hero">
        <div className="c-hero-copy">
          <span className="c-hero-label">{t('courier.deliveredToday')}</span>
          <strong className="c-hero-value">{profile.today.delivered}</strong>
          <span className="c-hero-sub">{t('courier.cashWithYou')}: {money(profile.today.cashCollected)}</span>
        </div>
        <svg className="c-hero-art" viewBox="0 0 120 90" aria-hidden>
          <rect x="6" y="58" width="108" height="3" rx="1.5" fill="#ffffff33" />
          <circle cx="30" cy="68" r="8" fill="var(--white-26)" stroke="var(--white-55)" strokeWidth="2" />
          <circle cx="90" cy="68" r="8" fill="var(--white-26)" stroke="var(--white-55)" strokeWidth="2" />
          <path d="M30 68h22l10-26h20l8 26h0" fill="none" stroke="var(--white)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="58" y="22" width="26" height="18" rx="4" fill="var(--white)" opacity="0.92" />
          <path d="M62 30h18M62 35h12" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </section>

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
                <span className="c-history-end">
                  {chip(o.status)}
                  <Icon name="chevron" size={16} />
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'profile' && (
        <section className="c-section">
          <div className="c-card" style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flexWrap: 'wrap' }}>
            <CourierAvatar name={profile.name ?? '؟'} photoUrl={profile.photoUrl} size={64} />
            <div style={{ flex: 1, minWidth: 180 }}>
              <h2 className="c-section-title">{t('courier.myPhoto')}</h2>
              <p className="c-hint">{t('courier.myPhotoHint')}</p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <label className="c-btn primary" style={{ cursor: 'pointer' }}>
                  {photoBusy ? '…' : t('courier.photoChoose')}
                  <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={photoBusy}
                    data-testid="courier-photo-input"
                    onChange={(e) => { void uploadPhoto(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {profile.photoUrl && (
                  <button type="button" className="c-btn" disabled={photoBusy} onClick={() => void removePhoto()}>{t('courier.photoRemove')}</button>
                )}
              </div>
            </div>
          </div>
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

    </main>
  );
}
