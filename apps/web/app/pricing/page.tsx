import Nav from '../../components/Nav';
import Footer from '../../components/Footer';

const plans = [
  {
    name: 'الأساسية', price: '199', period: 'جنيه/شهر', featured: false,
    cta: 'ابدأ التجربة المجانية',
    features: ['منيو واحد', 'حتى 50 منتجًا', 'رمز QR للطباعة', 'عربي وإنجليزي', 'عضوان بالفريق'],
  },
  {
    name: 'برو', price: '499', period: 'جنيه/شهر', featured: true,
    cta: 'ابدأ التجربة المجانية',
    features: ['حتى 5 منيوهات', 'منتجات غير محدودة', 'تخصيص الألوان والشعار', 'تحليلات المشاهدات', 'دعم أولوية'],
  },
];

export default function Page() {
  return (
    <>
      <Nav />
      <main className="container">
        <h1 className="section-title">الأسعار</h1>
        <p className="section-sub">تجربة مجانية 14 يومًا بدون بطاقة. ألغِ في أي وقت.</p>
        <div className="grid-2" style={{ maxWidth: 780, margin: '0 auto' }}>
          {plans.map((p) => (
            <div className={`card price-card ${p.featured ? 'featured' : ''}`} key={p.name}>
              {p.featured && <span className="badge">الأكثر اختيارًا</span>}
              <h3>{p.name}</h3>
              <div className="price-value">{p.price} <span>{p.period}</span></div>
              <ul className="check-list">
                {p.features.map((f) => <li key={f}>{f}</li>)}
              </ul>
              <a className={`btn ${p.featured ? 'btn-primary' : 'btn-ghost'}`} href="/register" style={{ marginTop: 'auto' }}>{p.cta}</a>
            </div>
          ))}
        </div>
        <p className="muted small" style={{ textAlign: 'center', marginTop: '1.5rem' }}>
          خصم شهرين عند الدفع السنوي. الأسعار شاملة الضريبة.
        </p>
      </main>
      <Footer />
    </>
  );
}
