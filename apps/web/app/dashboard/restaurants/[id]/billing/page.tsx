'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';

type Interval = 'MONTHLY' | 'ANNUAL';
interface Plan {
  id: string; code: string; name: string; monthlyPrice: string; annualPrice: string; currency: string;
  maxProducts: number | null; maxMenus: number | null; maxStorageMb: number | null;
  staffAccounts: boolean; analyticsEnabled: boolean; advancedCustomization: boolean;
}
interface Sub {
  id: string; status: 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED' | 'EXPIRED';
  interval: Interval; trialEndsAt: string | null; currentPeriodEnd: string | null; plan: Plan;
}
interface Invoice { id: string; number: string; amount: string; currency: string; status: string; createdAt: string }

export default function BillingPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const result = useSearchParams().get('result');
  const { t, locale } = useI18n();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [sub, setSub] = useState<Sub | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [interval, setIntervalState] = useState<Interval>('MONTHLY');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [banner, setBanner] = useState<'' | 'checking' | 'paid' | 'paidSlow' | 'failed'>(result === 'success' ? 'checking' : result ? 'failed' : '');
  const polls = useRef(0);
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    const [p, s, i] = await Promise.all([
      apiFetch<Plan[]>('/plans'),
      apiFetch<Sub | null>(`/restaurants/${restaurantId}/subscription`, { token: token() }),
      apiFetch<Invoice[]>(`/restaurants/${restaurantId}/invoices`, { token: token() }),
    ]);
    setPlans(p); setSub(s); setInvoices(i);
    return s;
  }, [restaurantId]);
  useEffect(() => { void load().catch(() => {}); }, [load]);

  // Back from checkout: the browser redirect proves nothing. Only the webhook
  // upgrades the plan, so poll until the subscription really says Pro/ACTIVE.
  useEffect(() => {
    if (banner !== 'checking') return;
    const id = setInterval(async () => {
      polls.current += 1;
      try {
        const s = await load();
        if (s && s.status === 'ACTIVE' && s.plan.code === 'pro') { setBanner('paid'); clearInterval(id); }
        else if (polls.current >= 15) { setBanner('paidSlow'); clearInterval(id); }
      } catch { /* keep polling */ }
    }, 1500);
    return () => clearInterval(id);
  }, [banner, load]);

  const errMsg = (e: unknown) => t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`);
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' }) : '');

  async function checkout(plan: Plan) {
    setBusy(plan.id); setError('');
    try {
      const r = await apiFetch<{ checkoutUrl: string }>(`/restaurants/${restaurantId}/subscription/checkout`, {
        method: 'POST', token: token(), body: JSON.stringify({ planId: plan.id, interval }),
      });
      window.location.href = r.checkoutUrl;
    } catch (e) { setError(errMsg(e)); setBusy(''); }
  }
  async function act(path: 'cancel' | 'resume') {
    setBusy(path); setError(''); setBanner('');
    try { await apiFetch(`/restaurants/${restaurantId}/subscription/${path}`, { method: 'POST', token: token() }); setConfirmCancel(false); await load(); }
    catch (e) { setError(errMsg(e)); }
    finally { setBusy(''); }
  }

  const live = sub && (['TRIAL', 'ACTIVE', 'PAST_DUE'].includes(sub.status) || (sub.status === 'CANCELLED' && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date()));
  const staffOn = !!(live && sub!.plan.staffAccounts);
  const features = (p: Plan) => [
    `${p.maxProducts ?? t('billing.unlimited')} ${t('billing.featProducts')}`,
    `${p.maxMenus ?? t('billing.unlimited')} ${t('billing.featMenus')}`,
    `${p.maxStorageMb ?? t('billing.unlimited')} ${t('billing.featStorage')}`,
    ...(p.analyticsEnabled ? [t('billing.featAnalytics')] : []),
    ...(p.advancedCustomization ? [t('billing.featCustom')] : []),
    p.staffAccounts ? t('billing.featStaff') : t('billing.featOwnerOnly'),
  ];

  return (
    <section className="bill">
      <h1 className="team-title">{t('billing.title')}</h1>
      <p className="muted">{t('billing.lead')}</p>

      {banner === 'checking' && <p className="bill-banner" role="status">{t('billing.checking')}</p>}
      {banner === 'paid' && <p className="bill-banner ok" role="status">{t('billing.paid')}</p>}
      {banner === 'paidSlow' && <p className="bill-banner" role="status">{t('billing.paidSlow')}</p>}
      {banner === 'failed' && <p className="bill-banner bad" role="alert">{t('billing.failed')}</p>}

      {sub && (
        <div className="card bill-current">
          <div>
            <span className="muted small">{t('billing.current')}</span>
            <h2>{sub.plan.name} <span className={'bill-status s-' + sub.status.toLowerCase()}>{t(`billing.status.${sub.status}`)}</span></h2>
            <p className="muted" data-testid="bill-dates">
              {sub.status === 'TRIAL' && `${t('billing.trialEnds')} ${date(sub.trialEndsAt)}`}
              {sub.status === 'ACTIVE' && `${t('billing.renews')} ${date(sub.currentPeriodEnd)}`}
              {sub.status === 'PAST_DUE' && `${t('billing.renews')} ${date(sub.currentPeriodEnd)}`}
              {sub.status === 'CANCELLED' && `${t('billing.cancelledNote')} ${date(sub.currentPeriodEnd)}`}
              {(sub.status === 'EXPIRED' || sub.status === 'SUSPENDED') && `${t('billing.endedOn')} ${date(sub.currentPeriodEnd ?? sub.trialEndsAt)}`}
            </p>
            {sub.status === 'CANCELLED' && sub.plan.staffAccounts && <p className="team-note">{t('billing.cancelledStaff')}</p>}
            <p className={staffOn ? 'team-ok' : 'bill-staffoff'}>{staffOn ? t('billing.staffOn') : t('billing.staffOff')}{' '}
              <Link href={`/dashboard/restaurants/${restaurantId}/team`}>{t('billing.teamLink')}</Link></p>
          </div>
          <div className="bill-actions">
            {sub.status === 'ACTIVE' && sub.plan.code !== 'starter' && (
              <button type="button" className="btn btn-ghost" disabled={busy === 'cancel'} onClick={() => (confirmCancel ? act('cancel') : setConfirmCancel(true))}>
                {confirmCancel ? t('billing.cancelSure') : t('billing.cancel')}
              </button>
            )}
            {sub.status === 'CANCELLED' && live && (
              <button type="button" className="btn btn-primary" disabled={busy === 'resume'} onClick={() => act('resume')}>{t('billing.resume')}</button>
            )}
          </div>
        </div>
      )}
      {error && <p className="alert-error" role="alert">{error}</p>}

      <div className="bill-toggle" role="group">
        {(['MONTHLY', 'ANNUAL'] as Interval[]).map((i) => (
          <button key={i} type="button" className={interval === i ? 'on' : ''} aria-pressed={interval === i} onClick={() => setIntervalState(i)}>
            {t(i === 'MONTHLY' ? 'billing.monthly' : 'billing.annual')}
          </button>
        ))}
      </div>

      <div className="bill-plans">
        {plans.map((p) => {
          const isCurrent = !!live && sub?.plan.id === p.id && sub.status !== 'TRIAL';
          const price = interval === 'ANNUAL' ? p.annualPrice : p.monthlyPrice;
          const onPaidPro = !!live && sub?.status !== 'TRIAL' && sub?.plan.code === 'pro';
          return (
            <div key={p.id} className={'card bill-plan' + (p.code === 'pro' ? ' featured' : '') + (isCurrent ? ' current' : '')} data-plan={p.code}>
              {isCurrent && <span className="badge">{t('billing.currentBadge')}</span>}
              <h3>{p.name}</h3>
              <div className="price-value">{formatPrice(price, p.currency, locale)} <span>{interval === 'ANNUAL' ? t('billing.perYear').split('/')[1] : t('billing.perMonth').split('/')[1]}</span></div>
              <ul className="check-list">{features(p).map((f) => <li key={f}>{f}</li>)}</ul>
              {isCurrent ? (
                <button type="button" className="btn btn-ghost" disabled>{t('billing.currentBadge')}</button>
              ) : p.code === 'starter' && onPaidPro ? (
                <p className="muted small">{t('billing.downgradeNote')}</p>
              ) : (
                <button type="button" className={'btn ' + (p.code === 'pro' ? 'btn-primary' : 'btn-ghost')} disabled={!!busy} onClick={() => checkout(p)}>
                  {busy === p.id ? t('billing.redirecting') : p.code === 'pro' ? t('billing.upgrade') : t('billing.subscribe')}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="card bill-inv">
        <h2>{t('billing.invoices')}</h2>
        {invoices.length === 0 ? <p className="muted small">{t('billing.noInvoices')}</p> : (
          <ul className="team-list">
            {invoices.map((i) => (
              <li key={i.id}>
                <div><strong dir="ltr">{i.number}</strong><small>{date(i.createdAt)}</small></div>
                <span>{formatPrice(i.amount, i.currency, locale)}</span>
                <span className={'team-role ' + (i.status === 'PAID' ? 'r-kitchen' : i.status === 'FAILED' ? 'r-cashier' : '')}>{t(`billing.inv.${i.status}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
