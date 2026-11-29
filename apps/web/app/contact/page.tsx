import Nav from '../../components/Nav';

export default function Page() {
  return (
    <>
      <Nav />
      <main>
        <h1>تواصل معنا</h1>
        <ul style={{ marginTop: "1.5rem", paddingInlineStart: "1.25rem" }}>
      <li key={"0"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>البريد: support@example.com</li>
      <li key={"1"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>واتساب: +20 100 000 0000</li>
      <li key={"2"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>الإسكندرية، مصر</li>
        </ul>
      </main>
    </>
  );
}
