'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { API_URL, apiFetch } from '../../../../../lib/api';
import { useI18n } from '../../../../../components/I18n';

interface Table {
  id: string;
  name: string;
  capacity: number | null;
  token: string;
  sortOrder: number;
}

/**
 * Floor tables. The owner sets the floor up here: add a table, rename it, move
 * it up or down, delete it, and print the QR that goes on the table. The QR
 * encodes the public menu plus that table's token, so a guest who scans it
 * orders from that table.
 */
export default function TablesPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const { t } = useI18n();
  const [tables, setTables] = useState<Table[]>([]);
  const [qr, setQr] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [okMsg, setOkMsg] = useState('');
  const token = () => localStorage.getItem('accessToken') ?? '';
  const urls = useRef<string[]>([]);

  const load = useCallback(async () => {
    const list = await apiFetch<Table[]>(`/restaurants/${restaurantId}/tables`, { token: token() }).catch(() => []);
    setTables(list);
  }, [restaurantId]);

  useEffect(() => { void load(); }, [load]);

  // The QR endpoint needs the bearer token, which an <img src> cannot send: fetch
  // each code once as a blob and hand the <img> an object URL.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const table of tables) {
        if (qr[table.id]) { next[table.id] = qr[table.id]; continue; }
        const res = await fetch(`${API_URL}/restaurants/${restaurantId}/tables/${table.id}/qr`, {
          headers: { authorization: `Bearer ${token()}` },
        }).catch(() => null);
        if (!res || !res.ok) continue;
        const url = URL.createObjectURL(await res.blob());
        urls.current.push(url);
        next[table.id] = url;
      }
      if (!cancelled) setQr((prev) => ({ ...prev, ...next }));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables, restaurantId]);

  useEffect(() => () => { urls.current.forEach((u) => URL.revokeObjectURL(u)); }, []);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(''); setOkMsg('');
    try { await fn(); setOkMsg(done); await load(); }
    catch (e) { setError(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
    finally { setBusy(false); }
  };

  const add = () => act(
    () => apiFetch(`/restaurants/${restaurantId}/tables`, {
      method: 'POST', token: token(),
      body: JSON.stringify({ name: name.trim(), ...(capacity ? { capacity: Number(capacity) } : {}) }),
    }),
    t('tables.added'),
  ).then(() => { setName(''); setCapacity(''); });

  const rename = (table: Table) => act(
    () => apiFetch(`/restaurants/${restaurantId}/tables/${table.id}`, {
      method: 'PATCH', token: token(), body: JSON.stringify({ name: editing?.name.trim() }),
    }),
    t('tables.saved'),
  ).then(() => setEditing(null));

  const remove = (table: Table) => {
    if (!window.confirm(t('tables.removeAsk').replace('{name}', table.name))) return;
    void act(
      () => apiFetch(`/restaurants/${restaurantId}/tables/${table.id}`, { method: 'DELETE', token: token() }),
      t('tables.removed'),
    );
  };

  /**
   * Kill the printed code and issue a new one. The old QR on the table stops
   * working, so the cached image for that table is dropped and refetched.
   */
  const rotate = (table: Table) => {
    if (!window.confirm(t('tables.rotateAsk').replace('{name}', table.name))) return;
    void act(
      () => apiFetch(`/restaurants/${restaurantId}/tables/${table.id}/rotate-token`, { method: 'POST', token: token() }),
      t('tables.rotated'),
    ).then(() => {
      const old = qr[table.id];
      if (old) { URL.revokeObjectURL(old); }
      setQr((prev) => { const next = { ...prev }; delete next[table.id]; return next; });
    });
  };

  /** Move one table one step and save the whole order, so the sheet stays in sync. */
  const move = (index: number, delta: number) => {
    const next = [...tables];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setTables(next);
    void act(
      () => apiFetch(`/restaurants/${restaurantId}/tables/reorder`, {
        method: 'POST', token: token(), body: JSON.stringify({ orderedIds: next.map((x) => x.id) }),
      }),
      t('tables.saved'),
    );
  };

  return (
    <main className="wrap" style={{ padding: '1rem' }}>
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #table-sheet, #table-sheet * { visibility: visible !important; }
          html, body { background: var(--white) !important; }
          #table-sheet { position: absolute; inset-block-start: 0; inset-inline: 0; margin-inline: 4mm; background: var(--white); padding-block-start: 4mm; }
          #table-sheet .cell { break-inside: avoid; page-break-inside: avoid; }
          @page { margin: 10mm; }
        }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{t('tables.title')}</h1>
          <p className="muted small" style={{ margin: '0.25rem 0 0', maxWidth: 620 }}>{t('tables.lead')}</p>
        </div>
        <button type="button" className="btn" disabled={busy || tables.length === 0} onClick={() => window.print()}>
          {t('tables.printAll')}
        </button>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); if (name.trim()) void add(); }}
        style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', marginTop: '1rem', flexWrap: 'wrap' }}
      >
        <label className="small" style={{ display: 'grid', gap: 4 }}>
          {t('tables.name')}
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('tables.namePh')} maxLength={40} required />
        </label>
        <label className="small" style={{ display: 'grid', gap: 4, width: 130 }}>
          {t('tables.capacity')}
          <input className="input" value={capacity} onChange={(e) => setCapacity(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
        </label>
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>{t('tables.add')}</button>
      </form>

      {error && <p role="alert" style={{ color: 'var(--red-600)', fontWeight: 700, marginTop: '0.6rem' }}>{error}</p>}
      {okMsg && <p role="status" style={{ color: 'var(--green-600)', fontWeight: 700, marginTop: '0.6rem' }}>{okMsg}</p>}

      {tables.length === 0 ? (
        <p className="muted" style={{ marginTop: '1.5rem' }}>{t('tables.empty')}</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '1rem 0 0', display: 'grid', gap: '0.6rem' }}>
          {tables.map((table, i) => (
            <li key={table.id} data-testid="table-row"
              style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', border: '1px solid #e5e7eb', borderRadius: 12, padding: '0.6rem 0.75rem', flexWrap: 'wrap' }}>
              {qr[table.id]
                ? <img src={qr[table.id]} alt="" width={64} height={64} style={{ background: 'var(--white)', borderRadius: 6 }} />
                : <span aria-hidden style={{ display: 'inline-block', width: 64, height: 64, background: 'var(--white)', borderRadius: 6 }} />}
              <div style={{ flex: 1, minWidth: 140 }}>
                {editing?.id === table.id ? (
                  <input className="input" value={editing.name} maxLength={40} autoFocus
                    onChange={(e) => setEditing({ id: table.id, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') void rename(table); if (e.key === 'Escape') setEditing(null); }} />
                ) : (
                  <strong>{table.name}</strong>
                )}
                <div className="muted small">
                  {table.capacity ? `${table.capacity}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn" disabled={i === 0 || busy} aria-label={t('tables.up')} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="btn" disabled={i === tables.length - 1 || busy} aria-label={t('tables.down')} onClick={() => move(i, 1)}>↓</button>
                {editing?.id === table.id ? (
                  <button type="button" className="btn btn-primary" disabled={busy || !editing.name.trim()} onClick={() => void rename(table)}>{t('common.save')}</button>
                ) : (
                  <button type="button" className="btn" onClick={() => setEditing({ id: table.id, name: table.name })}>{t('tables.rename')}</button>
                )}
                <button type="button" className="btn" disabled={busy} onClick={() => rotate(table)}>{t('tables.rotate')}</button>
                <button type="button" className="btn" disabled={busy} onClick={() => remove(table)}>{t('tables.remove')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Print sheet: one cell per table, two across, so the codes come out at a
          size a phone camera reads from a table top. Hidden on screen. */}
      <section id="table-sheet" aria-label={t('tables.sheetTitle')} style={{ display: 'none' }}>
        <h2 style={{ fontSize: '1rem' }}>{t('tables.sheetTitle')}</h2>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8mm' }}>
          {tables.map((table) => (
            <div key={table.id} className="cell" style={{ border: '1px dashed var(--black)', padding: '4mm', textAlign: 'center' }}>
              {qr[table.id] && <img src={qr[table.id]} alt="" style={{ width: '38mm', height: '38mm' }} />}
              <div style={{ fontWeight: 800, fontSize: '14pt', marginTop: '2mm' }}>{table.name}</div>
              <div style={{ fontSize: '9pt' }}>{t('tables.scanHint')}</div>
            </div>
          ))}
        </div>
      </section>
      <style>{`@media print { #table-sheet { display: block !important; } }`}</style>
    </main>
  );
}
