/**
 * Aurora — slow-moving gradient light fields behind the hero. Server-rendered
 * markup; every bit of motion is a CSS transform animation in globals.css,
 * so there is no JS cost and prefers-reduced-motion collapses it to a static
 * wash. Own-built, inspired by the aurora backgrounds on reactbits.dev.
 */
export default function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <span className="aurora-blob aurora-a" />
      <span className="aurora-blob aurora-b" />
      <span className="aurora-blob aurora-c" />
    </div>
  );
}
