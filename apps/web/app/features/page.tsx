import Nav from '../../components/Nav';

export default function Page() {
  return (
    <>
      <Nav />
      <main>
        <h1>المميزات</h1>
        <ul style={{ marginTop: "1.5rem", paddingInlineStart: "1.25rem" }}>
      <li key={"0"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>منيو رقمي بالعربي والإنجليزي مع دعم كامل للاتجاه RTL</li>
      <li key={"1"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>رمز QR فوري لكل مطعم</li>
      <li key={"2"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>صور وأسعار وتنويعات وإضافات لكل منتج</li>
      <li key={"3"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>لوحة تحكم سهلة لإدارة المنيو من الموبايل</li>
      <li key={"4"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>نشر وإلغاء نشر بضغطة واحدة</li>
      <li key={"5"} style={{ marginBottom: "0.75rem", color: "#c6d0da" }}>تحليلات مشاهدات المنيو (قريبًا)</li>
        </ul>
      </main>
    </>
  );
}
