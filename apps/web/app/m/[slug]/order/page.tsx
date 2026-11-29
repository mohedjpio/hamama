'use client';
import { use, useEffect, useState } from 'react';
import { API_URL } from '../../../../lib/api';
import { translate, LOCALES, type Locale } from '../../../../lib/i18n';
import { OrderStatus } from '../../../../components/menu-templates/ordering';

const LAST_ORDER_KEY = (slug: string) => `menusaas-last-order:${slug}`;
const colors = { bg: '#ffffff', fg: '#1c1c1e', card: '#f7f5f2', accent: '#b5622e' };

/**
 * Paymob return page: the customer lands here after the hosted checkout.
 * Nothing from the redirect is trusted — the page reads the last order from
 * localStorage (same browser that placed it) and polls the server lookup
 * endpoint for the real payment state, with a retry path when it failed.
 */
export default function OrderReturnPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [lang, setLang] = useState<Locale>('ar');
  const [last, setLast] = useState<{ orderNumber: number; phone: string } | null>(null);
  const [payState, setPayState] = useState<{ paymentMethod?: string; paymentStatus?: string }>({});
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState('');

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_ORDER_KEY(slug));
      if (raw) setLast(JSON.parse(raw));
      const storedLang = localStorage.getItem(`menusaas-menu-lang:${slug}`);
      if (storedLang && (LOCALES as readonly string[]).includes(storedLang)) setLang(storedLang as Locale);
    } catch { /* fine */ }
  }, [slug]);

  const t = (key: string) => translate(lang, key);
  const isRtl = lang === 'ar';

  const retry = async () => {
    if (!last) return;
    setRetrying(true);
    setRetryError('');
    try {
      const res = await fetch(`${API_URL}/public/menus/${slug}/orders/${last.orderNumber}/retry-payment`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ customerPhone: last.phone }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (body.paymentUrl) window.location.assign(body.paymentUrl);
    } catch {
      setRetryError(t('order.payFailed'));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <main dir={isRtl ? 'rtl' : 'ltr'} style={{
      minHeight: '100vh', background: colors.bg, color: colors.fg,
      display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '2rem 1rem',
      fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <div style={{ width: '100%', maxWidth: 460, background: colors.card, borderRadius: 18, padding: '1.4rem' }}>
        <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end', marginBottom: '0.8rem' }}>
          {LOCALES.map((l) => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} style={{
              border: `1.5px solid ${lang === l ? colors.accent : colors.fg + '33'}`, background: 'transparent',
              color: colors.fg, borderRadius: 8, padding: '0.2rem 0.6rem', cursor: 'pointer', fontWeight: 700,
            }}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>

        <h1 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '0 0 0.4rem' }}>
          {t('order.tracking')} #{last?.orderNumber ?? ''}
        </h1>

        {!last && <p style={{ opacity: 0.7 }}>{t('order.noLastOrder')}</p>}

        {last && (
          <>
            {payState.paymentMethod === 'ONLINE' && (
              <p style={{ fontSize: '0.85rem', opacity: 0.75, margin: '0.2rem 0 0.6rem' }}>
                {payState.paymentStatus === 'PENDING' && t('order.payPendingHint')}
                {payState.paymentStatus === 'PAID' && t('order.payPaidHint')}
                {payState.paymentStatus === 'FAILED' && t('order.payFailedHint')}
              </p>
            )}

            <OrderStatus slug={slug} orderNumber={last.orderNumber} phone={last.phone} lang={lang} colors={colors} onPaymentState={setPayState} />

            {payState.paymentMethod === 'ONLINE' && payState.paymentStatus === 'FAILED' && (
              <button type="button" onClick={retry} disabled={retrying} style={{
                width: '100%', marginTop: '1rem', padding: '0.75rem', borderRadius: 12, border: 'none',
                background: colors.accent, color: '#fff', fontWeight: 800, fontSize: '1rem',
                cursor: retrying ? 'wait' : 'pointer', opacity: retrying ? 0.7 : 1,
              }}>
                {retrying ? t('order.payChecking') : t('order.payRetry')}
              </button>
            )}
            {retryError && <p role="alert" style={{ color: '#c0392b', fontSize: '0.85rem', marginTop: '0.5rem' }}>{retryError}</p>}
          </>
        )}

        <a href={`/m/${slug}`} style={{ display: 'block', textAlign: 'center', marginTop: '1.2rem', color: colors.accent, fontWeight: 700 }}>
          {t('order.backToMenu')}
        </a>
      </div>
    </main>
  );
}
