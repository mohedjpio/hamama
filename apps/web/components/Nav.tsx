export default function Nav() {
  return (
    <nav className="nav">
      <a href="/" className="brand">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" stroke="#c14e1d" strokeWidth="1.5" />
          <path d="M8 9h8M8 13h8M8 17h5" stroke="#c14e1d" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        منيو SaaS
      </a>
      <span className="nav-links">
        <a href="/features">المميزات</a>
        <a href="/pricing">الأسعار</a>
        <a href="/faq">الأسئلة الشائعة</a>
        <a href="/contact">تواصل</a>
      </span>
      <span className="spacer" />
      <a href="/login">دخول</a>
      <a href="/register" className="btn btn-primary" style={{ padding: '0.45rem 1rem' }}>ابدأ مجانًا</a>
    </nav>
  );
}
