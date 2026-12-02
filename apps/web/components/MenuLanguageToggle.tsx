'use client';
import { useRouter, useSearchParams } from 'next/navigation';

const LABELS: Record<string, string> = { ar: 'عربي', en: 'English', fr: 'Français' };

/** Language toggle for the end customer on a public menu page.
 *  Switches ?lang= in the URL so links stay shareable. */
export default function MenuLanguageToggle({ current }: { current: string }) {
  const router = useRouter();
  const params = useSearchParams();
  return (
    <span role="group" aria-label="Language" className="lang-seg">
      {['ar', 'en', 'fr'].map((l) => (
        <button
          key={l}
          className={'lang-seg-item' + (current === l ? ' active' : '')}
          aria-pressed={current === l}
          onClick={() => {
            const q = new URLSearchParams(params.toString());
            q.set('lang', l);
            router.push(`?${q.toString()}`, { scroll: false });
          }}
        >
          {LABELS[l]}
        </button>
      ))}
    </span>
  );
}
