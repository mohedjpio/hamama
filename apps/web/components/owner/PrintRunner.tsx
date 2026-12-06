'use client';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch, mediaUrl } from '../../lib/api';
import { waitForPrintReady } from '../../lib/print-ready';

type Line =
  | { k: 'title'; a: string } | { k: 'center'; a: string } | { k: 'rule' }
  | { k: 'row'; a: string; b: string; bold?: boolean };

interface Job { id: string; kind: string; orderId: string | null; payload: { lines: Line[]; logoUrl?: string | null } }

/**
 * The till's printer is whichever dashboard page is open. Mounted in the app
 * shell, so orders, stats, shift - any page - leases the next due job and
 * prints it. The lease is a database lease: two open pages never print the same
 * check, and a page that dies mid-print releases it after 60 seconds.
 *
 * Silent printing needs the browser started with --kiosk-printing (see
 * apps/print-agent/README.md); without it the browser's print dialog opens.
 */
export default function PrintRunner() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const busy = useRef(false);
  const tabId = useRef('');

  useEffect(() => {
    let id = sessionStorage.getItem('print_tab_id');
    if (!id) { id = `tab-${Math.random().toString(36).slice(2, 10)}`; sessionStorage.setItem('print_tab_id', id); }
    tabId.current = id;
  }, []);

  useEffect(() => {
    if (!restaurantId) return;
    let stop = false;
    const tick = async () => {
      if (stop || busy.current || document.hidden || job) return;
      busy.current = true;
      try {
        const j = await apiFetch<Job | null>(`/restaurants/${restaurantId}/print/jobs/claim`, {
          method: 'POST', token: localStorage.getItem('accessToken') ?? '', body: JSON.stringify({ tabId: tabId.current }),
        }).catch(() => null);
        if (j && j.payload?.lines) setJob(j);
      } finally { busy.current = false; }
    };
    void tick();
    const t = setInterval(() => void tick(), 8000);
    const onVisible = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [restaurantId, job]);

  // Print once the check is on the page, then ACK. The lease already stopped anyone else taking it.
  useEffect(() => {
    if (!job || !restaurantId) return;
    let cancelled = false;
    const done = async (ok: boolean, error?: string) => {
      if (cancelled) return;
      cancelled = true;
      await apiFetch(`/restaurants/${restaurantId}/print/jobs/${job.id}/ack`, {
        method: 'POST', token: localStorage.getItem('accessToken') ?? '', body: JSON.stringify({ ok, ...(error ? { error } : {}) }),
      }).catch(() => undefined);
      setJob(null);
    };
    const after = () => void done(true);
    window.addEventListener('afterprint', after);
    // Fonts and the page's entrance animation: printing before they settle gives a
    // page that is measured too short and rasterised under the blur filter.
    void (async () => {
      await waitForPrintReady();
      if (cancelled) return;
      try { window.print(); } catch (e) { void done(false, String((e as Error).message)); }
    })();
    // A dialog the cashier never closes must not hold the check forever: after 90s the lease is released.
    const guard = setTimeout(() => void done(true), 90_000);
    return () => { cancelled = true; clearTimeout(guard); window.removeEventListener('afterprint', after); };
  }, [job, restaurantId]);

  if (!job) return null;
  return (
    <div className="receipt-root" data-testid="print-runner" aria-hidden>
      <div className="receipt" dir="rtl" style={{ width: '72mm', background: 'var(--white)', color: 'var(--black)', padding: '2mm', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px', lineHeight: 1.5 }}>
        {/* The tenant's own logo, from the job the server built for this order. A file
            that is missing or unreadable drops out instead of printing a hole. */}
        {job.payload.logoUrl && (
          <img
            src={mediaUrl(job.payload.logoUrl) ?? undefined}
            alt=""
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
            style={{
              display: 'block', margin: '0 auto 1.5mm', width: '24mm', maxHeight: '24mm', objectFit: 'contain',
              filter: 'grayscale(1) brightness(0.8) contrast(6)',
            }}
          />
        )}
        {job.payload.lines.map((l, i) => {
          if (l.k === 'rule') return <div key={i} style={{ borderTop: '1px dashed var(--black)', margin: '2mm 0' }} />;
          if (l.k === 'title') return <div key={i} style={{ textAlign: 'center', fontWeight: 800, fontSize: '14px' }}>{l.a}</div>;
          if (l.k === 'center') return <div key={i} style={{ textAlign: 'center' }}>{l.a}</div>;
          return (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '2mm', fontWeight: l.bold ? 800 : 400 }}>
              <span>{l.a}</span><span style={{ whiteSpace: 'nowrap' }}>{l.b}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
