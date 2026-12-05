import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import AuthStage from '../../components/AuthStage';

export default function LoginPage() {
  return (
    <>
      <Nav />
      <main>
        <AuthStage initial="login" />
      </main>
      <Footer />
    </>
  );
}
