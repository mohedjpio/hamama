'use client';
import { useEffect, useState } from 'react';
import { API_URL, mediaUrl } from '../../../../lib/api';
import { translate, LOCALES, type Locale } from '../../../../lib/i18n';
import { OrderStatus } from '../../../../components/menu-templates/ordering';
import SoulBackdrop from '../../../../components/SoulBackdrop';
import ThemeGlow from '../../../../components/ThemeGlow';

const LAST_ORDER_KEY = (slug: string) => `menusaas-last-order:${slug}`;

type Colors = { bg: string; fg: string; card: string; accent: string };
type PayState = { paymentMethod?: string; paymentStatus?: string };

/**
 * Themed payment return / order tracking. All motion is transform/opacity,
 * gated behind prefers-reduced-motion: no-preference, so reduced-motion
 * users get the same page fully settled.
 */
export function OrderReturnClient({ slug, colors, radius, restaurantName, logoUrl, initialLang }: {
  slug: string; colors: Colors; radius: string; restaurantName: string;
  logoUrl: string | null; initialLang?: string;
}) {
  const [lang, setLang] = useState<Locale>(
    initialLang && (LOCALES as readonly string[]).includes(initialLang) ? initialLang as Locale : 'ar',
  );
  const [last, setLast] = useState<{ orderNumber: number; phone: string } | null>(null);
  const [payState, setPayState] = useState<PayState>({});
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const raw = localStorage.getItem(LAST_ORDER_KEY(slug));
      if (raw) setLast(JSON.parse(raw));
      const storedLang = localStorage.getItem(`menusaas-menu-lang:${slug}`);
      if (!initialLang && storedLang && (LOCALES as readonly string[]).includes(storedLang)) setLang(storedLang as Locale);
    } catch { /* fine */ }
  }, [slug, initialLang]);

  const t = (key: string) => translate(lang, key);
  const isRtl = lang === 'ar';
  const logo = mediaUrl(logoUrl);
  const status = payState.paymentStatus;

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

  const stateColor = status === 'PAID' ? '#1e8449' : status === 'FAILED' ? '#c0392b' : '#b9770e';

  return (
    <main dir={isRtl ? 'rtl' : 'ltr'} style={{
      position: 'relative', minHeight: '100vh', background: colors.bg, color: colors.fg,
      overflow: 'hidden', fontFamily: 'system-ui, -apple-system, sans-serif',
    }}>
      <div aria-hidden className="ort-decor" style={{ position: 'absolute', inset: 0, color: colors.accent, pointerEvents: 'none' }}>
        <ThemeGlow accent={colors.accent} />
        <SoulBackdrop variant="section" />
      </div>

      <style>{`
        /* keep backdrop decor clear of the title area on narrow screens */
        @media (max-width: 560px) {
          .ort-decor .soul-shape:first-child { display: none; }
          .ort-decor .soul-shape:nth-child(3) { top: 46%; }
        }
        @media (prefers-reduced-motion: no-preference) {
          .ort-rise { animation: ort-rise 480ms cubic-bezier(.22,1,.36,1) both; }
          .ort-rise-1 { animation-delay: 60ms; }
          .ort-rise-2 { animation-delay: 140ms; }
          .ort-rise-3 { animation-delay: 220ms; }
          @keyframes ort-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }

          .ort-check-circle { stroke-dasharray: 166; stroke-dashoffset: 166; animation: ort-draw 700ms ease-out forwards; }
          .ort-check-mark { stroke-dasharray: 48; stroke-dashoffset: 48; animation: ort-draw 420ms 480ms ease-out forwards; }
          @keyframes ort-draw { to { stroke-dashoffset: 0; } }

          .ort-pop { animation: ort-pop 600ms cubic-bezier(.34,1.56,.64,1) 640ms both; transform-origin: center; }
          @keyframes ort-pop { 0% { transform: scale(1); } 45% { transform: scale(1.12); } 100% { transform: scale(1); } }
          .ort-ring { animation: ort-ring 900ms ease-out 500ms both; transform-origin: center; }
          @keyframes ort-ring { from { opacity: 0.55; transform: scale(0.7); } to { opacity: 0; transform: scale(1.65); } }

          .ort-pulse { animation: ort-pulse 1.6s ease-in-out infinite; transform-origin: center; }
          @keyframes ort-pulse { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.14); opacity: 0.55; } }
          .ort-spin { animation: ort-spin 1.4s linear infinite; transform-origin: center; }
          @keyframes ort-spin { to { transform: rotate(360deg); } }

          .ort-shake { animation: ort-shake 480ms ease-in-out 160ms both; }
          @keyframes ort-shake {
            0%, 100% { transform: translateX(0); }
            20% { transform: translateX(-6px); } 40% { transform: translateX(6px); }
            60% { transform: translateX(-4px); } 80% { transform: translateX(4px); }
          }
        }
      `}</style>

      <div style={{ position: 'relative', zIndex: 1, maxWidth: 480, margin: '0 auto', padding: '1.2rem 1rem 3rem' }}>
        {/* language toggle */}
        <div className={mounted ? 'ort-rise' : undefined} style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
          {LOCALES.map((l) => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} style={{
              border: `1.5px solid ${lang === l ? colors.accent : colors.fg + '33'}`, background: colors.card,
              color: colors.fg, borderRadius: 8, padding: '0.2rem 0.6rem', cursor: 'pointer', fontWeight: 700,
            }}>
              {l.toUpperCase()}
            </button>
          ))}
        </div>

        {/* restaurant header */}
        <header className={mounted ? 'ort-rise ort-rise-1' : undefined} style={{ textAlign: 'center', marginTop: '1.4rem' }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={restaurantName} style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: `3px solid ${colors.accent}55` }} />
          ) : (
            <div aria-hidden style={{
              width: 64, height: 64, borderRadius: '50%', margin: '0 auto', display: 'grid', placeItems: 'center',
              background: `${colors.accent}1c`, color: colors.accent, fontSize: '1.5rem', fontWeight: 800,
            }}>
              {restaurantName.trim().charAt(0)}
            </div>
          )}
          <h1 style={{ fontSize: '1.25rem', fontWeight: 800, margin: '0.6rem 0 0' }}>{restaurantName}</h1>
        </header>

        {/* status card */}
        <section className={mounted ? 'ort-rise ort-rise-2' : undefined} style={{
          marginTop: '1.2rem', background: colors.card, borderRadius: radius, padding: '1.4rem 1.2rem',
          boxShadow: '0 10px 30px rgba(0,0,0,0.08)',
        }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>
            {t('order.tracking')}{last ? ` #${last.orderNumber}` : ''}
          </h2>

          {!last && <p style={{ opacity: 0.7, marginTop: '0.6rem' }}>{t('order.noLastOrder')}</p>}

          {last && payState.paymentMethod === 'ONLINE' && (
            <div className={mounted ? 'ort-rise ort-rise-3' : undefined} style={{ textAlign: 'center', marginTop: '1rem' }}>
              {/* animated payment icon: final state is the base style; motion
                  only under no-preference */}
              <svg width="84" height="84" viewBox="0 0 84 84" role="img"
                aria-label={status ? t(`order.pay${status === 'PENDING' ? 'Pending' : status === 'PAID' ? 'Paid' : status === 'FAILED' ? 'Failed' : 'Unpaid'}`) : ''}>
                {status === 'PAID' && (
                  <g className="ort-pop">
                    <circle className="ort-ring" cx="42" cy="42" r="38" fill="none" stroke={stateColor} strokeWidth="2" />
                    <circle className="ort-check-circle" cx="42" cy="42" r="27" fill={`${stateColor}1c`} stroke={stateColor} strokeWidth="3" />
                    <path className="ort-check-mark" d="M30 43.5 38.5 52 55 33" fill="none" stroke={stateColor} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                )}
                {status === 'FAILED' && (
                  <g className="ort-shake">
                    <circle cx="42" cy="42" r="27" fill={`${stateColor}1c`} stroke={stateColor} strokeWidth="3" />
                    <path d="M33 33 51 51 M51 33 33 51" stroke={stateColor} strokeWidth="4.5" strokeLinecap="round" />
                  </g>
                )}
                {(status === 'PENDING' || status === 'UNPAID' || !status) && (
                  <g>
                    <circle className="ort-pulse" cx="42" cy="42" r="20" fill={`${stateColor}1c`} />
                    <circle className="ort-spin" cx="42" cy="42" r="27" fill="none" stroke={stateColor} strokeWidth="3"
                      strokeDasharray="42 128" strokeLinecap="round" />
                  </g>
                )}
              </svg>

              <p style={{ fontWeight: 800, color: stateColor, margin: '0.4rem 0 0', fontSize: '1.05rem' }}>
                {status === 'PAID' && t('order.payPaid')}
                {status === 'FAILED' && t('order.payFailed')}
                {(status === 'PENDING' || !status) && t('order.payPending')}
                {status === 'UNPAID' && t('order.payUnpaid')}
              </p>
              <p style={{ fontSize: '0.85rem', opacity: 0.7, margin: '0.3rem 0 0' }}>
                {status === 'PAID' && t('order.payPaidHint')}
                {status === 'FAILED' && t('order.payFailedHint')}
                {(status === 'PENDING' || status === 'UNPAID' || !status) && t('order.payPendingHint')}
              </p>
            </div>
          )}

          {last && (
            <div style={{ marginTop: '0.6rem' }}>
              <OrderStatus slug={slug} orderNumber={last.orderNumber} phone={last.phone} lang={lang} colors={colors} onPaymentState={setPayState} />
            </div>
          )}

          {payState.paymentMethod === 'ONLINE' && status === 'FAILED' && (
            <button type="button" onClick={retry} disabled={retrying} style={{
              width: '100%', marginTop: '1rem', padding: '0.75rem', borderRadius: 12, border: 'none',
              background: colors.accent, color: '#fff', fontWeight: 800, fontSize: '1rem',
              cursor: retrying ? 'wait' : 'pointer', opacity: retrying ? 0.7 : 1,
              transition: 'transform 160ms ease, opacity 160ms ease',
            }}>
              {retrying ? t('order.payChecking') : t('order.payRetry')}
            </button>
          )}
          {retryError && <p role="alert" style={{ color: '#c0392b', fontSize: '0.85rem', marginTop: '0.5rem' }}>{retryError}</p>}
        </section>

        <a href={`/m/${slug}`} className={mounted ? 'ort-rise ort-rise-3' : undefined} style={{
          display: 'block', textAlign: 'center', marginTop: '1.2rem', color: colors.accent, fontWeight: 700,
        }}>
          {t('order.backToMenu')}
        </a>
      </div>
    </main>
  );
}
