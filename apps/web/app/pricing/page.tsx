import Nav from '../../components/Nav';

export default function Page() {
  return (
    <>
      <Nav />
      <main>
        <h1>الأسعار</h1>
        <ul style={{ marginTop: "1.5rem", paddingInlineStart: "1.25rem" }}>
      <li key={"0"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>الباقة الأساسية: 199 جنيه/شهر - منيو واحد، 50 منتج، عضوان بالفريق</li>
      <li key={"1"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>باقة برو: 499 جنيه/شهر - 5 منيوهات، منتجات غير محدودة، تحليلات وتخصيص متقدم</li>
      <li key={"2"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>خصم شهرين عند الدفع السنوي</li>
      <li key={"3"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>تجربة مجانية 14 يوم بدون بطاقة</li>
        </ul>
      </main>
    </>
  );
}
