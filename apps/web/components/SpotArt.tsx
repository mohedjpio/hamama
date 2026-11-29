/**
 * SpotArt — small warm line illustrations for empty states and quiet corners.
 * Static by design; the motion lives in SoulBackdrop. Inline SVG, inherits
 * currentColor so it works on any tone.
 */
const ART: Record<string, string[]> = {
  // a plate with a cloche
  plate: ['M4 15h16', 'M12 7a7 7 0 0 1 7 8H5a7 7 0 0 1 7-8Z', 'M12 5v2', 'M3 19h18'],
  // an open menu booklet
  menu: ['M4 4h7a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4V4Z', 'M20 4h-7a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h7V4Z', 'M7 8h3M7 11h3M14 8h3M14 11h3'],
  // a steaming cup
  cup: ['M5 9h11v5a5 5 0 0 1-11 0V9Z', 'M16 10h2a2.5 2.5 0 0 1 0 5h-2', 'M8 5.5c0-1 .8-1 .8-2M12 5.5c0-1 .8-1 .8-2', 'M4 20h14'],
  // a QR code
  qr: ['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v7M17 21h4'],
};

export default function SpotArt({ kind, size = 72 }: { kind: keyof typeof ART; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="spot-art"
    >
      {ART[kind].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
