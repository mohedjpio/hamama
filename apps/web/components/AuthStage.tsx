'use client';
import { mirrorTokenCookie } from '../lib/token-cookie';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '../lib/api';
import { useI18n } from './I18n';

/**
 * Login + sign-up in one glass card with a sliding colour panel. Own-built.
 * Wide screens: the panel slides across, its slanted edge morphs, the
 * outgoing form fades and the incoming one rises in. Narrow screens: a tab
 * switch with a sliding pill and the same cross-fade (no panel).
 * /login and /register stay real routes: the URL follows the visible form.
 * Auth logic (endpoints, payloads, 2FA, error codes) is unchanged.
 */
type Mode = 'login' | 'register';
const SWAP_MS = 750;

export const Icon = ({ d }: { d: string }) => (
  <svg className="af-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
export const P = {
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  eyeOff: 'M3 3l18 18M10.6 6.1A9.5 9.5 0 0112 6c6 0 10 6 10 6a17 17 0 01-3.2 3.7M6.6 7.6C3.9 9.4 2 12 2 12s4 7 10 7c1.5 0 2.9-.4 4.1-1M9.9 9.9a3 3 0 004.2 4.2',
  key: 'M14 10a4 4 0 11-1.2 2.8L4 21v-3l3-3H5l-.5-2L10 7',
  arrow: 'M5 12h14M13 6l6 6-6 6',
};

export function Field({ icon, children, trailing }: { icon: string; children: React.ReactNode; trailing?: React.ReactNode }) {
  return <div className="af-field"><Icon d={icon} />{children}{trailing}</div>;
}

export function PasswordInput({ value, onChange, placeholder, minLength, autoComplete }: { value: string; onChange: (v: string) => void; placeholder: string; minLength?: number; autoComplete: string }) {
  const [show, setShow] = useState(false);
  const { t } = useI18n();
  return (
    <Field icon={P.lock} trailing={
      <button type="button" className="af-eye" aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')} aria-pressed={show} onClick={() => setShow((s) => !s)}>
        <Icon d={show ? P.eyeOff : P.eye} />
      </button>
    }>
      <input required type={show ? 'text' : 'password'} minLength={minLength} placeholder={placeholder} value={value}
        autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function LoginForm({ onSwitch }: { onSwitch: () => void }) {
  const router = useRouter();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [twoFactorToken, setTwoFactorToken] = useState('');
  const [code, setCode] = useState('');

  type LoginResponse =
    | { accessToken: string; refreshToken: string; user: { id: string; email: string; name: string } }
    | { requiresTwoFactor: true; twoFactorToken: string };

  async function finish(res: { accessToken: string; refreshToken: string; user?: { email: string } }) {
    localStorage.setItem('accessToken', res.accessToken);
    await mirrorTokenCookie(res.accessToken);
    localStorage.setItem('refreshToken', res.refreshToken);
    if (res.user?.email) localStorage.setItem('userEmail', res.user.email);
    router.push('/dashboard');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<LoginResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      if ('requiresTwoFactor' in res) { setTwoFactorToken(res.twoFactorToken); setCode(''); } else await finish(res);
    } catch (err) {
      setError(t(`errors.${(err as { code?: string }).code ?? 'GENERIC'}`));
    } finally { setBusy(false); }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await apiFetch<{ accessToken: string; refreshToken: string; user: { email: string } }>('/auth/login/2fa', {
        method: 'POST', body: JSON.stringify({ twoFactorToken, code }),
      });
      await finish(res);
    } catch (err) {
      const c = (err as { code?: string }).code;
      setError(c === 'INVALID_CREDENTIALS' ? t('auth.badTwoFactor') : t(`errors.${c ?? 'GENERIC'}`));
    } finally { setBusy(false); }
  }

  return (
    <>
      <h1 className="af-title">{t('auth.loginTitle')}</h1>
      {twoFactorToken ? (
        <form onSubmit={submitCode} className="af-form">
          <p className="af-hint">{t('auth.twoFactorHint')}</p>
          <Field icon={P.key}>
            <input required inputMode="numeric" pattern="[0-9]{6}" placeholder="123456" value={code}
              onChange={(e) => setCode(e.target.value)} aria-label="2FA code" autoFocus autoComplete="one-time-code" />
          </Field>
          {error && <p className="alert-error" role="alert">{error}</p>}
          <button className="af-submit" disabled={busy}>{busy ? t('common.busy') : t('auth.twoFactorBtn')}</button>
          <button type="button" className="af-link" onClick={() => { setTwoFactorToken(''); setError(''); }}>{t('common.back')}</button>
        </form>
      ) : (
        <form onSubmit={submit} className="af-form">
          <Field icon={P.mail}>
            <input required type="email" placeholder={t('auth.email')} value={email} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <PasswordInput value={password} onChange={setPassword} placeholder={t('auth.password')} autoComplete="current-password" />
          {error && <p className="alert-error" role="alert">{error}</p>}
          <button className="af-submit" disabled={busy}>{busy ? t('common.busy') : t('auth.loginBtn')}</button>
        </form>
      )}
      <p className="af-foot">
        {t('auth.noAccount')} <button type="button" className="af-link af-link-strong" onClick={onSwitch}>{t('auth.registerNow')}</button>
      </p>
      <p className="af-foot"><a href="/forgot-password">{t('auth.forgot')}</a></p>
    </>
  );
}

function RegisterForm({ onSwitch }: { onSwitch: () => void }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // The UI language becomes the account language (verification emails etc).
      await apiFetch('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password, locale }) });
      const res = await apiFetch<{ accessToken: string; refreshToken: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      localStorage.setItem('accessToken', res.accessToken);
      await mirrorTokenCookie(res.accessToken);
      localStorage.setItem('refreshToken', res.refreshToken);
      router.push('/dashboard');
    } catch (err) {
      setError(t(`errors.${(err as { code?: string }).code ?? 'REGISTER_FAILED'}`));
    } finally { setBusy(false); }
  }

  return (
    <>
      <h1 className="af-title">{t('auth.registerTitle')}</h1>
      <form onSubmit={submit} className="af-form">
        <Field icon={P.user}>
          <input required placeholder={t('auth.name')} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field icon={P.mail}>
          <input required type="email" placeholder={t('auth.email')} value={email} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <PasswordInput value={password} onChange={setPassword} placeholder={t('auth.passwordHint')} minLength={8} autoComplete="new-password" />
        {error && <p className="alert-error" role="alert">{error}</p>}
        <button className="af-submit" disabled={busy}>{busy ? t('common.busy') : t('auth.registerBtn')}</button>
      </form>
      <p className="af-foot">
        {t('auth.haveAccount')} <button type="button" className="af-link af-link-strong" onClick={onSwitch}>{t('auth.loginBtn')}</button>
      </p>
    </>
  );
}

function PanelText({ mode, onSwitch }: { mode: Mode; onSwitch: () => void }) {
  const { t } = useI18n();
  const toLogin = mode === 'register'; // panel sits over the left/start half in register mode and invites to log in
  return (
    <div className="af-panel-text">
      <h2>{toLogin ? t('auth.welcomeBack') : t('auth.helloFriend')}</h2>
      <p>{toLogin ? t('auth.welcomeBackText') : t('auth.helloFriendText')}</p>
      <button type="button" className="af-ghost" onClick={onSwitch}>
        {toLogin ? t('auth.loginBtn') : t('auth.registerBtn')}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P.arrow} /></svg>
      </button>
    </div>
  );
}

export default function AuthStage({ initial }: { initial: Mode }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>(initial);
  const [prev, setPrev] = useState<Mode | null>(null);
  const [narrow, setNarrow] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 819px)');
    const apply = () => setNarrow(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => { mq.removeEventListener('change', apply); if (timer.current) clearTimeout(timer.current); };
  }, []);

  function go(next: Mode) {
    if (next === mode) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPrev(reduce ? null : mode);
    setMode(next);
    window.history.replaceState(null, '', next === 'login' ? '/login' : '/register');
    if (timer.current) clearTimeout(timer.current);
    if (!reduce) timer.current = setTimeout(() => setPrev(null), SWAP_MS);
  }

  const forms: Mode[] = prev ? [prev, mode] : [mode];
  const swapping = prev !== null;

  return (
    <div className="auth-stage">
      <div className="auth-shapes" aria-hidden="true">
        <i className="as-1" /><i className="as-2" /><i className="as-3" /><i className="as-4" />
      </div>
      <div className={`af-card af-${mode} ${swapping ? 'af-swapping' : ''}`} data-mode={mode} style={{ backdropFilter: 'blur(18px) saturate(1.3)', WebkitBackdropFilter: 'blur(18px) saturate(1.3)' }}>
        <span className="af-sheen" aria-hidden="true" />
        {narrow && (
          <div className="af-tabs" role="tablist" aria-label={t('auth.loginTitle') + ' / ' + t('auth.registerTitle')}>
            <span className="af-pill" aria-hidden="true" />
            <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => go('login')}>{t('auth.loginTitle')}</button>
            <button type="button" role="tab" aria-selected={mode === 'register'} onClick={() => go('register')}>{t('auth.registerTitle')}</button>
          </div>
        )}
        {!narrow && (
          <div className="af-panel" aria-hidden={false}>
            <div className="af-panel-glow" aria-hidden="true" />
            {forms.map((m) => (
              <div key={m} className={`af-panel-layer ${m === mode ? 'in' : 'out'}`} {...(m !== mode ? { inert: true } : {})}>
                <PanelText mode={m} onSwitch={() => go(m === 'login' ? 'register' : 'login')} />
              </div>
            ))}
          </div>
        )}
        {forms.map((m) => (
          <section key={m} className={`af-side af-side-${m} ${m === mode ? 'in' : 'out'}`} role={narrow ? 'tabpanel' : undefined} {...(m !== mode ? { inert: true, 'aria-hidden': true } : {})}>
            {m === 'login' ? <LoginForm onSwitch={() => go('register')} /> : <RegisterForm onSwitch={() => go('login')} />}
          </section>
        ))}
      </div>
    </div>
  );
}

