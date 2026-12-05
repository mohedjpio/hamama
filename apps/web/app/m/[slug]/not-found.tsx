/**
 * A menu that is gone, suspended or never existed lands here instead of the raw
 * Next 404: the guest scanned a code or followed a link, so they get a page that
 * explains it in the restaurant's language rather than a blank system error.
 */
export default function MenuUnavailable() {
  return (
    <main
      dir="rtl"
      style={{
        minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '2rem',
        background: '#FAF7F2', color: '#241C15',
        fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
      }}
    >
      <div style={{ maxWidth: 420, textAlign: 'center' }}>
        <div style={{ fontSize: '2.4rem', lineHeight: 1 }} aria-hidden>🍽️</div>
        <h1 style={{ fontSize: '1.35rem', fontWeight: 800, margin: '0.9rem 0 0.5rem' }}>المنيو ده مش متاح دلوقتي</h1>
        <p style={{ margin: 0, lineHeight: 1.9, color: '#5A4B3F' }}>
          المطعم ممكن يكون قافل مؤقتًا، أو الرابط قديم. جرّب تمسح كود الطاولة تاني، أو اسأل الاستاف.
        </p>
        <p dir="ltr" style={{ margin: '1rem 0 0', fontSize: '0.9rem', color: '#8A7868' }}>
          This menu isn&apos;t available right now.
        </p>
      </div>
    </main>
  );
}
