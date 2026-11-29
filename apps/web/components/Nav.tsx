export default function Nav() {
  return (
    <nav style={{ display: 'flex', gap: '1.25rem', padding: '1rem 1.5rem', borderBottom: '1px solid #22303e', alignItems: 'center', flexWrap: 'wrap' }}>
      <a href="/" style={{ color: '#e2552f', fontWeight: 800, textDecoration: 'none', fontSize: '1.15rem' }}>منيو SaaS</a>
      <a href="/features" style={{ color: '#93a1b0', textDecoration: 'none' }}>المميزات</a>
      <a href="/pricing" style={{ color: '#93a1b0', textDecoration: 'none' }}>الأسعار</a>
      <a href="/faq" style={{ color: '#93a1b0', textDecoration: 'none' }}>الأسئلة الشائعة</a>
      <a href="/contact" style={{ color: '#93a1b0', textDecoration: 'none' }}>تواصل</a>
      <span style={{ flex: 1 }} />
      <a href="/login" style={{ color: '#e7edf3', textDecoration: 'none' }}>دخول</a>
      <a href="/register" className="cta" style={{ padding: '0.45rem 1rem' }}>ابدأ مجانًا</a>
    </nav>
  );
}
