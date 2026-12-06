import Link from 'next/link';
import SoulBackdrop from '../components/SoulBackdrop';
import ThemeGlow from '../components/ThemeGlow';

/**
 * Styled 404 — also the page a customer sees for a bad, unpublished or
 * suspended menu slug (the public menu page calls notFound() for all three,
 * so existence/suspension never leak through different responses).
 */
export default function NotFound() {
  return (
    <main dir="rtl" style={{
      position: 'relative', minHeight: '100vh', background: '#faf7f2', color: '#1c1c1e',
      overflow: 'hidden', fontFamily: 'system-ui, -apple-system, sans-serif',
      display: 'grid', placeItems: 'center', padding: '2rem 1rem',
    }}>
      <div aria-hidden style={{ position: 'absolute', inset: 0, color: '#b5622e', pointerEvents: 'none' }}>
        <ThemeGlow accent="#b5622e" />
        <SoulBackdrop variant="hero" />
      </div>
      <style>{`
        @media (prefers-reduced-motion: no-preference) {
          .nf-rise { animation: nf-rise 480ms cubic-bezier(.22,1,.36,1) both; }
          .nf-rise-1 { animation-delay: 120ms; }
          @keyframes nf-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        }
      `}</style>
      <div style={{ position: 'relative', zIndex: 1, textAlign: 'center', maxWidth: 420 }}>
        <p className="nf-rise" style={{ fontSize: '3rem', margin: 0 }} aria-hidden>🍽️</p>
        <h1 className="nf-rise" style={{ fontSize: '1.4rem', fontWeight: 800, margin: '0.8rem 0 0' }}>
          الصفحة دي مش موجودة
        </h1>
        <p className="nf-rise" style={{ opacity: 0.7, marginTop: '0.5rem', lineHeight: 1.7 }}>
          اللينك ممكن يكون غلط أو المنيو مش متاح دلوقتي.
        </p>
        <p className="nf-rise nf-rise-1" style={{ opacity: 0.65, fontSize: '0.9rem', lineHeight: 1.7 }} dir="ltr">
          This page doesn&apos;t exist — the link may be wrong or the menu is unavailable.
        </p>
        <Link href="/" className="nf-rise nf-rise-1" style={{
          display: 'inline-block', marginTop: '1.2rem', background: '#b5622e', color: 'var(--white)',
          padding: '0.7rem 1.6rem', borderRadius: 12, fontWeight: 800, textDecoration: 'none',
        }}>
          الرئيسية
        </Link>
      </div>
    </main>
  );
}
