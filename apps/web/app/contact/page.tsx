import Nav from '../../components/Nav';
import Footer from '../../components/Footer';

export default function Page() {
  return (
    <>
      <Nav />
      <main className="container" style={{ maxWidth: 640 }}>
        <h1>تواصل معنا</h1>
        <p className="lead">نسرد عادة خلال يوم عمل واحد.</p>
        <div className="card" style={{ marginTop: '2rem', display: 'grid', gap: '1rem' }}>
          <div>
            <h3>البريد الإلكتروني</h3>
            <p><a href="mailto:support@example.com">support@example.com</a></p>
          </div>
          <div>
            <h3>واتساب</h3>
            <p className="muted" dir="ltr" style={{ textAlign: 'start' }}>+20 100 000 0000</p>
          </div>
          <div>
            <h3>الموقع</h3>
            <p className="muted">الإسكندرية، مصر</p>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
