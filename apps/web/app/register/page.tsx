import Nav from '../../components/Nav';
import AuthStage from '../../components/AuthStage';

export default function RegisterPage() {
  return (
    <>
      <Nav />
      <main>
        <AuthStage initial="register" />
      </main>
    </>
  );
}
