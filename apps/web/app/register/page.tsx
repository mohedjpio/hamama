import Nav from '../../components/Nav';
import Footer from '../../components/Footer';
import AuthStage from '../../components/AuthStage';

export default function RegisterPage() {
  return (
    <>
      <Nav />
      <main>
        <AuthStage initial="register" />
      </main>
      <Footer />
    </>
  );
}
