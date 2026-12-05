const P: Record<string, string> = {
  instagram: 'M7.5 3h9A4.5 4.5 0 0 1 21 7.5v9a4.5 4.5 0 0 1-4.5 4.5h-9A4.5 4.5 0 0 1 3 16.5v-9A4.5 4.5 0 0 1 7.5 3Zm4.5 5.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Zm5-1.7a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8Z',
  facebook: 'M14 8.5V6.9c0-.8.2-1.2 1.3-1.2H17V3h-2.4C12 3 10.8 4.5 10.8 6.7v1.8H8.5V11h2.3v10H14V11h2.5l.4-2.5H14Z',
  x: 'M17.8 3h3l-6.5 7.5L22 21h-6l-4.7-6.1L5.9 21h-3l7-8L2.5 3h6.1l4.2 5.6L17.8 3Zm-1 16.2h1.7L7.7 4.7H5.9l10.9 14.5Z',
  linkedin: 'M5 9h3.2v10H5V9Zm1.6-5a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8ZM10.2 9h3v1.4c.5-.9 1.6-1.6 3.1-1.6 3 0 3.7 2 3.7 4.6V19h-3.2v-5c0-1.2 0-2.6-1.6-2.6s-1.8 1.2-1.8 2.5V19h-3.2V9Z',
};
const LABEL: Record<string, string> = { instagram: 'Instagram', facebook: 'Facebook', x: 'X', linkedin: 'LinkedIn' };

/**
 * Social icons. No URLs yet: each is an inert, non-clickable placeholder.
 * To activate one, pass its real link in `links`.
 */
export default function Social({ links = {} }: { links?: Record<string, string> }) {
  return (
    <div className="social" role="list">
      {Object.keys(P).map((k) => {
        const svg = (
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d={P[k]} /></svg>
        );
        return links[k] ? (
          <a key={k} role="listitem" className="social-i" href={links[k]} aria-label={LABEL[k]} target="_blank" rel="noopener noreferrer">{svg}</a>
        ) : (
          <span key={k} role="listitem" className="social-i" aria-hidden="true" title="">{svg}</span>
        );
      })}
    </div>
  );
}
