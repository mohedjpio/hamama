'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import { useI18n } from '../I18n';
import { formatPrice } from '../../lib/format';

export interface AdminPlan {
  id: string; code: string; name: string; monthlyPrice: string; annualPrice: string; currency: string;
  maxProducts: number | null; maxMenus: number | null; maxTeamMembers: number | null; maxStorageMb: number | null; maxCouriers: number;
  staffAccounts: boolean; analyticsEnabled: boolean; advancedCustomization: boolean; isActive: boolean; subscribers: number;
}

interface Form {
  code: string; name: string; monthlyPrice: string; annualPrice: string;
  maxProducts: string; maxMenus: string; maxTeamMembers: string; maxStorageMb: string; maxCouriers: string;
  staffAccounts: boolean; analyticsEnabled: boolean; advancedCustomization: boolean;
}
const EMPTY: Form = {
  code: '', name: '', monthlyPrice: '', annualPrice: '', maxProducts: '', maxMenus: '', maxTeamMembers: '', maxStorageMb: '', maxCouriers: '0',
  staffAccounts: false, analyticsEnabled: false, advancedCustomization: false,
};
const LIMITS = ['maxProducts', 'maxMenus', 'maxTeamMembers', 'maxStorageMb'] as const;

const toForm = (p: AdminPlan): Form => ({
  code: p.code, name: p.name, monthlyPrice: String(Number(p.monthlyPrice)), annualPrice: String(Number(p.annualPrice)),
  maxProducts: p.maxProducts == null ? '' : String(p.maxProducts), maxMenus: p.maxMenus == null ? '' : String(p.maxMenus),
  maxTeamMembers: p.maxTeamMembers == null ? '' : String(p.maxTeamMembers), maxStorageMb: p.maxStorageMb == null ? '' : String(p.maxStorageMb), maxCouriers: String(p.maxCouriers ?? 0),
  staffAccounts: p.staffAccounts, analyticsEnabled: p.analyticsEnabled, advancedCustomization: p.advancedCustomization,
});

/** Super admin plan management. Renders nothing when the admin lacks plans.manage. */
export default function PlansSection() {
  const { t, locale } = useI18n();
  const [plans, setPlans] = useState<AdminPlan[] | null>(null);
  const [allowed, setAllowed] = useState(true);
  const [editing, setEditing] = useState<string | 'new' | ''>('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmOff, setConfirmOff] = useState('');
  const token = () => localStorage.getItem('accessToken')!;

  const load = useCallback(async () => {
    try { setPlans(await apiFetch<AdminPlan[]>('/admin/plans/all', { token: token() })); }
    catch (e) { if ((e as { status?: number }).status === 403) setAllowed(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!allowed) return null;

  const errMsg = (e: unknown) => {
    const code = (e as { code?: string }).code ?? '';
    const key = `adminPlans.err.${code}`;
    const m = t(key);
    return m === key ? t('adminPlans.err.GENERIC') : m;
  };

  function open(id: string | 'new') {
    setError(''); setNotice(''); setConfirmOff('');
    if (editing === id) { setEditing(''); return; }
    setEditing(id);
    setForm(id === 'new' ? EMPTY : toForm(plans!.find((p) => p.id === id)!));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); setNotice('');
    const num = (s: string) => (s.trim() === '' ? null : Number(s));
    const body: Record<string, unknown> = {
      name: form.name.trim(), monthlyPrice: Number(form.monthlyPrice), annualPrice: Number(form.annualPrice),
      staffAccounts: form.staffAccounts, analyticsEnabled: form.analyticsEnabled, advancedCustomization: form.advancedCustomization,
    };
    for (const k of LIMITS) body[k] = num(form[k]);
    body.maxCouriers = Math.max(0, Math.floor(Number(form.maxCouriers) || 0));
    if (editing === 'new') body.code = form.code.trim();
    setBusy(true);
    try {
      await apiFetch(editing === 'new' ? '/admin/plans' : `/admin/plans/${editing}`, {
        method: editing === 'new' ? 'POST' : 'PATCH', token: token(), body: JSON.stringify(body),
      });
      setNotice(editing === 'new' ? t('adminPlans.created') : t('adminPlans.saved'));
      setEditing(''); await load();
    } catch (err) { setError(errMsg(err)); }
    finally { setBusy(false); }
  }

  async function toggle(p: AdminPlan) {
    setError(''); setNotice('');
    if (p.isActive && confirmOff !== p.id) { setConfirmOff(p.id); return; }
    setConfirmOff('');
    try {
      await apiFetch(`/admin/plans/${p.id}/${p.isActive ? 'deactivate' : 'activate'}`, { method: 'POST', token: token(), body: JSON.stringify({}) });
      setNotice(p.isActive ? t('adminPlans.deactivated') : t('adminPlans.activated')); await load();
    } catch (err) { setError(errMsg(err)); }
  }

  const lim = (v: number | null) => (v == null ? t('adminPlans.unlimited') : String(v));
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const formEl = (
    <form className="ap-form" onSubmit={save} aria-label={t('adminPlans.formLabel')}>
      <p className="muted small ap-note">{t('adminPlans.priceNote')}</p>
      <div className="ap-grid">
        {editing === 'new' && (
          <label>{t('adminPlans.code')}
            <input value={form.code} onChange={set('code')} required pattern="[a-z][a-z0-9_\-]{1,31}" dir="ltr" placeholder="growth" />
            <span className="muted small">{t('adminPlans.codeHint')}</span>
          </label>
        )}
        <label>{t('adminPlans.name')}<input value={form.name} onChange={set('name')} required maxLength={60} /></label>
        <label>{t('adminPlans.monthly')}<input value={form.monthlyPrice} onChange={set('monthlyPrice')} required type="number" min="0" step="0.01" inputMode="decimal" dir="ltr" /></label>
        <label>{t('adminPlans.annual')}<input value={form.annualPrice} onChange={set('annualPrice')} required type="number" min="0" step="0.01" inputMode="decimal" dir="ltr" /></label>
        <label>{t('adminPlans.maxProducts')}<input value={form.maxProducts} onChange={set('maxProducts')} type="number" min="0" step="1" placeholder={t('adminPlans.unlimited')} dir="ltr" /></label>
        <label>{t('adminPlans.maxMenus')}<input value={form.maxMenus} onChange={set('maxMenus')} type="number" min="0" step="1" placeholder={t('adminPlans.unlimited')} dir="ltr" /></label>
        <label>{t('adminPlans.maxTeamMembers')}<input value={form.maxTeamMembers} onChange={set('maxTeamMembers')} type="number" min="0" max="50" step="1" placeholder={t('adminPlans.unlimited')} dir="ltr" /></label>
        <label>{t('adminPlans.maxCouriers')}<input value={form.maxCouriers} onChange={set('maxCouriers')} type="number" min="0" max="50" step="1" required dir="ltr" /></label>
        <label>{t('adminPlans.maxStorageMb')}<input value={form.maxStorageMb} onChange={set('maxStorageMb')} type="number" min="0" step="1" placeholder={t('adminPlans.unlimited')} dir="ltr" /></label>
      </div>
      <div className="ap-checks">
        <label><input type="checkbox" checked={form.staffAccounts} onChange={set('staffAccounts')} /> {t('adminPlans.staffAccounts')}</label>
        <label><input type="checkbox" checked={form.analyticsEnabled} onChange={set('analyticsEnabled')} /> {t('adminPlans.analytics')}</label>
        <label><input type="checkbox" checked={form.advancedCustomization} onChange={set('advancedCustomization')} /> {t('adminPlans.customization')}</label>
      </div>
      <div className="ap-actions">
        <button className="btn btn-primary" disabled={busy}>{t('adminPlans.save')}</button>
        <button type="button" className="btn btn-ghost" onClick={() => setEditing('')}>{t('adminPlans.cancel')}</button>
      </div>
    </form>
  );

  return (
    <section id="plans" className="card ap">
      <div className="ap-head">
        <h2>{t('adminPlans.title')}</h2>
        <button type="button" className="btn btn-primary ap-new" onClick={() => open('new')}>{editing === 'new' ? t('adminPlans.cancel') : t('adminPlans.new')}</button>
      </div>
      <p className="muted small">{t('adminPlans.lead')}</p>
      {notice && <p className="bill-banner ok" role="status">{notice}</p>}
      {error && <p className="bill-banner bad" role="alert">{error}</p>}
      {editing === 'new' && <div className="ap-card ap-card-form">{formEl}</div>}
      <ul className="ap-list">
        {(plans ?? []).map((p) => (
          <li key={p.id} className={'ap-card' + (p.isActive ? '' : ' off')} data-plan={p.code}>
            <div className="ap-top">
              <div>
                <h3>{p.name} <span className="muted small ap-code" dir="ltr">{p.code}</span></h3>
                <p className="ap-price">
                  <strong>{formatPrice(p.monthlyPrice, p.currency, locale)}</strong> <span className="muted small">{t('adminPlans.perMonth')}</span>
                  <span className="ap-sep">·</span>
                  <strong>{formatPrice(p.annualPrice, p.currency, locale)}</strong> <span className="muted small">{t('adminPlans.perYear')}</span>
                </p>
              </div>
              <div className="ap-badges">
                <span className={'bill-status ' + (p.isActive ? 's-active' : 's-expired')}>{p.isActive ? t('adminPlans.onSale') : t('adminPlans.offSale')}</span>
                <span className="muted small ap-subs">{t('adminPlans.subscribers')}: {p.subscribers}</span>
              </div>
            </div>
            <ul className="ap-chips">
              <li>{t('adminPlans.maxProducts')}: {lim(p.maxProducts)}</li>
              <li>{t('adminPlans.maxMenus')}: {lim(p.maxMenus)}</li>
              <li>{t('adminPlans.maxTeamMembers')}: {lim(p.maxTeamMembers)}</li>
              <li>{t('adminPlans.maxCouriers')}: {p.maxCouriers ?? 0}</li>
              <li>{t('adminPlans.maxStorageMb')}: {lim(p.maxStorageMb)}</li>
              <li className={p.staffAccounts ? 'yes' : 'no'}>{t('adminPlans.staffAccounts')}</li>
              <li className={p.analyticsEnabled ? 'yes' : 'no'}>{t('adminPlans.analytics')}</li>
              <li className={p.advancedCustomization ? 'yes' : 'no'}>{t('adminPlans.customization')}</li>
            </ul>
            <div className="ap-actions">
              <button type="button" className="btn btn-ghost" onClick={() => open(p.id)} aria-expanded={editing === p.id}>{t('adminPlans.edit')}</button>
              {p.code !== 'starter' || !p.isActive ? (
                <button type="button" className={'btn btn-ghost' + (p.isActive ? ' danger' : '')} onClick={() => void toggle(p)}>
                  {p.isActive ? (confirmOff === p.id ? t('adminPlans.confirmOff') : t('adminPlans.deactivate')) : t('adminPlans.activate')}
                </button>
              ) : <span className="muted small">{t('adminPlans.protected')}</span>}
            </div>
            {confirmOff === p.id && <p className="muted small">{t('adminPlans.offNote')}</p>}
            {editing === p.id && formEl}
          </li>
        ))}
      </ul>
    </section>
  );
}
