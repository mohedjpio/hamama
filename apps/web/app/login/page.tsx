import Nav from '../../components/Nav';
import AuthStage from '../../components/AuthStage';

export default function LoginPage() {
  return (
    <>
      <Nav />
      <main>
        <AuthStage initial="login" />
      </main>
    </>
  );
}
