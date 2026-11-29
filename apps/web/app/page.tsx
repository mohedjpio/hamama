import Nav from '../components/Nav';
import Footer from '../components/Footer';

const features = [
  { title: 'عربي وإنجليزي', text: 'منيو ثنائي اللغة مع دعم كامل للاتجاه من اليمين لليسار، يتبدل حسب لغة عميلك', icon: 'M4 6h16M4 12h10M4 18h14' },
  { title: 'QR فوري', text: 'رمز QR جاهز للطباعة لكل مطعم. عميلك يمسح ويتصفح، بدون تحميل أي تطبيق.', icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h3v3h-3zM20 17v3h-3' },
  { title: 'تحديث لحظي', text: 'غيّر سعرًا أو أخفِ صنفًا نافدًا من موبايلك، ويظهر التعديل للعملاء فورًا', icon: 'M12 3v18M3 12h18' },
];

const steps = [
  { title: 'أنشئ حسابك ومطعمك', text: 'تسجيل بالبريد فقط، وتجربة 14 يومًا بدون بطاقة' },
  { title: 'أضف الأقسام والأصناف', text: 'أسعار وصور وتنويعات وإضافات لكل منتج، من الموبايل' },
  { title: 'انشر والصق الـ QR', text: 'بضغطة واحدة يصير المنيو متاحًا على رابطك الخاص' },
];

export default function LandingPage() {
  return (
    <>
      <Nav />
      <main className="container">
        <section className="hero">
          <div>
            <p className="hero-eyebrow">للمطاعم والكافيهات في مصر</p>
            <h1>قوائم طعام رقمية لمطعمك أو كافيهك</h1>
            <p className="lead">
              أنشئ منيو احترافي، خصّص تصميمه، وانشره برمز <bdi dir="ltr">QR</bdi>. عملاؤك يتصفحون
              بدون تحميل أي تطبيق. عربي وإنجليزي، من الموبايل أولاً.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href="/register">ابدأ مجانًا</a>
              <a className="btn btn-ghost" href="/pricing">شاهد الأسعار</a>
            </div>
          </div>
          <div className="menu-mock" aria-hidden="true">
            <div className="menu-mock-head">
              <strong>مطعم الشرق</strong>
              <div className="muted small">المنيو الرئيسي</div>
            </div>
            {[['كباب حلبي', '١٢٠'], ['شيش طاووق', '٩٥'], ['ريش ضأن', '١٨٠'], ['أم علي', '٤٥']].map(([n, p]) => (
              <div className="menu-mock-item" key={n}>
                <span>{n}</span>
                <span className="menu-mock-dots" />
                <span className="menu-mock-price">{p} ج.م.</span>
              </div>
            ))}
          </div>
        </section>

        <section className="section">
          <h2 className="section-title">كل ما يحتاجه منيوك</h2>
          <p className="section-sub">من الإنشاء حتى النشر، في دقائق</p>
          <div className="grid-3">
            {features.map((f) => (
              <div className="card" key={f.title}>
                <span className="icon-chip">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={f.icon} /></svg>
                </span>
                <h3>{f.title}</h3>
                <p className="muted" style={{ marginTop: '0.4rem' }}>{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section">
          <h2 className="section-title">كيف يعمل</h2>
          <p className="section-sub">ثلاث خطوات ويصير منيوك على موبايلات عملائك</p>
          <div className="steps">
            {steps.map((s) => (
              <div className="step card" key={s.title}>
                <h3>{s.title}</h3>
                <p className="muted" style={{ marginTop: '0.4rem' }}>{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section" style={{ textAlign: 'center' }}>
          <div className="card card-lift" style={{ padding: '2.5rem' }}>
            <h2>جاهز تنشئ منيو مطعمك؟</h2>
            <p className="muted" style={{ margin: '0.6rem 0 1.5rem' }}>تجربة مجانية 14 يومًا. بدون بطاقة، وتلغي في أي وقت.</p>
            <a className="btn btn-primary" href="/register">ابدأ مجانًا</a>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
