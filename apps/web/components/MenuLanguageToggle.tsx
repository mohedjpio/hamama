'use client';
import { useRouter, useSearchParams } from 'next/navigation';

const LABELS: Record<string, string> = { ar: 'عربي', en: 'English', fr: 'Français' };

/** Language toggle for the end customer on a public menu page.
 *  Switches ?lang= in the URL so links stay shareable. */
export default function MenuLanguageToggle({ current }: { current: string }) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <span role="group" aria-label="Language" style={{ display: 'inline-flex', gap: 4 }}>
      {['ar', 'en', 'fr'].map((l) => (
        <button
          key={l}
          aria-pressed={current === l}
          onClick={() => {
            const q = new URLSearchParams(params.toString());
            q.set('lang', l);
            router.push(`?${q.toString()}`);
          }}
          style={{
            border: current === l ? '1.5px solid currentColor' : '1px solid transparent',
            background: 'none', cursor: 'pointer', color: 'inherit',
            padding: '0.25rem 0.6rem', borderRadius: 999, fontSize: '0.85rem',
            opacity: current === l ? 1 : 0.6,
            fontWeight: current === l ? 700 : 400,
          }}
        >
          {LABELS[l]}
        </button>
      ))}
    </span>
  );
}
