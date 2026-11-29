import Nav from '../../components/Nav';

export default function Page() {
  return (
    <>
      <Nav />
      <main>
        <h1>الأسئلة الشائعة</h1>
        <ul style={{ marginTop: "1.5rem", paddingInlineStart: "1.25rem" }}>
      <li key={"0"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>هل يحتاج عميلي لتطبيق؟ لا، المنيو يعمل من المتصفح مباشرة عبر رمز QR.</li>
      <li key={"1"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>هل يدعم العربي؟ نعم، عربي وإنجليزي مع RTL كامل.</li>
      <li key={"2"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>كيف أحدّث الأسعار؟ من لوحة التحكم، والتعديل يظهر فورًا.</li>
      <li key={"3"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>هل أستطيع إلغاء الاشتراك؟ نعم في أي وقت من لوحة التحكم.</li>
        </ul>
      </main>
    </>
  );
}
