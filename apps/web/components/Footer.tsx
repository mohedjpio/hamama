export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <strong style={{ color: 'var(--ink)' }}>منيو SaaS</strong>
        <a href="/features">المميزات</a>
        <a href="/pricing">الأسعار</a>
        <a href="/faq">الأسئلة الشائعة</a>
        <a href="/contact">تواصل</a>
        <span style={{ flex: 1 }} />
        <span>صُنع في مصر</span>
      </div>
    </footer>
  );
}
