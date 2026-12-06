'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';

type MethodName = 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE';
interface Money {
  byMethod: { method: MethodName; count: number; amount: number }[];
  byType: { type: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number }[];
  channels?: { channel: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number; share: number }[];
  collected: number; orders: number; cashDifference: number | null; undelivered: number;
}
interface ItemsReport {
  kind: 'items'; currency: string; deliveryFees: number; grandTotal: number;
  rows: { name: string; variantName?: string | null; quantity: number; amount: number }[];
}
type Report = { kind: 'income' | 'drawer' } | ItemsReport;
interface Shift {
  id: string; userId: string; deviceId: string; cashierName: string | null; cashierEmail: string | null;
  status: 'OPEN' | 'CLOSED'; openedAt: string; closedAt: string | null; day?: string; timezoneOffsetMinutes?: number | null;
  openingCash: number; countedCash: number | null; closeNote: string | null; money?: Money; reports?: Report[];
  clearedTables?: { tableId: string; tableName: string; at: string; byName: string | null }[];
}

const PRINT_CSS = `
/* The report sheets exist only for the printer. */
.shift-rep { display: none; }
@media print {
  .shifts-screen { display: none !important; }
  .shift-rep { display: none; }
  body[data-print-report="income"] .shift-rep-income,
  body[data-print-report="items"] .shift-rep-items,
  body[data-print-report="drawer"] .shift-rep-drawer { display: block; }
}
`;

/**
 * The manager's shift log: who is open right now, every shift before it, and
 * any shift's full details. Printing a shift's three reports is the same three
 * jobs the till prints on close, so a reprint matches what the cashier got.
 */
export default function ShiftsPage() {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();

  const [open, setOpen] = useState<Shift[]>([]);
  const [log, setLog] = useState<Shift[]>([]);
  const [sel, setSel] = useState<Shift | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const [queue, setQueue] = useState<Report[]>([]);
  const [printing, setPrinting] = useState<Report | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, l] = await Promise.all([
        apiFetch<Shift[]>(`/restaurants/${restaurantId}/shifts/open`, { token: token() }),
        apiFetch<Shift[]>(`/restaurants/${restaurantId}/shifts`, { token: token() }),
      ]);
      setOpen(o); setLog(l);
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    } finally { setLoaded(true); }
  }, [restaurantId, t]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (printing || queue.length === 0) return;
    setPrinting(queue[0]);
    setQueue((q) => q.slice(1));
  }, [printing, queue]);
  useEffect(() => {
    if (!printing) return;
    document.body.dataset.printReport = printing.kind;
    const done = () => { setPrinting(null); delete document.body.dataset.printReport; };
    window.addEventListener('afterprint', done);
    const kick = setTimeout(() => window.print(), 80);
    const guard = setTimeout(done, 30000);
    return () => { window.removeEventListener('afterprint', done); clearTimeout(kick); clearTimeout(guard); };
  }, [printing]);

  const openDetail = async (s: Shift) => {
    try { setSel(await apiFetch<Shift>(`/restaurants/${restaurantId}/shifts/${s.id}`, { token: token() })); }
    catch (e) { setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`)); }
  };

  const money = (v: number | null) => (v === null ? '—' : formatPrice(String(v), 'EGP', locale));
  const when = (v: string | null) => (v ? new Date(v).toLocaleString(locale) : '—');

  return (
    <main style={{ padding: '1.2rem 1rem 4rem', maxWidth: 1000, margin: '0 auto' }}>
      <style>{PRINT_CSS}</style>
      <div className="shifts-screen">
        <h1 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>{t('shift.logTitle')}</h1>
        {err && <p role="alert" style={{ color: 'var(--red-600)', marginTop: '0.6rem', fontWeight: 700 }}>{err}</p>}

        <section style={{ marginTop: '1rem' }}>
          <h2 style={{ fontSize: '1.05rem', margin: 0 }}>{t('shift.openNow')}</h2>
          {loaded && open.length === 0 && <p className="muted small" style={{ margin: '0.3rem 0 0' }}>{t('shift.noOpen')}</p>}
          <div style={{ display: 'grid', gap: '0.6rem', marginTop: '0.5rem', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            {open.map((s) => (
              <button key={s.id} type="button" onClick={() => void openDetail(s)}
                className="card" style={{ padding: '0.8rem', textAlign: 'start', cursor: 'pointer', border: '1px solid #15803d55' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <strong>{s.cashierName ?? '—'}</strong>
                  <span className="chip" style={{ background: 'var(--green-600)', color: 'var(--white)' }}>{t('shift.open')}</span>
                </div>
                <p className="muted small" style={{ margin: '0.25rem 0 0' }}>{t('shift.since')} {when(s.openedAt)}</p>
                <p className="small" style={{ margin: '0.25rem 0 0', fontWeight: 700 }}>{t('shift.collectedSoFar')}: {money(s.money?.collected ?? 0)}</p>
                {!!s.money?.undelivered && (
                  <p className="small" style={{ margin: '0.25rem 0 0', color: '#a02116', fontWeight: 700 }}>{t('shift.undelivered')}: {s.money.undelivered}</p>
                )}
              </button>
            ))}
          </div>
        </section>

        <section style={{ marginTop: '1.3rem' }}>
          <h2 style={{ fontSize: '1.05rem', margin: '0 0 0.5rem' }}>{t('shift.logTitle')}</h2>
          {loaded && log.length === 0 && <p className="muted small">{t('shift.none')}</p>}
          {log.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%', fontSize: '0.88rem', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'start', opacity: 0.7 }}>
                    <th style={{ padding: '0.4rem' }}>{t('shift.cashier')}</th>
                    <th style={{ padding: '0.4rem' }}>{t('shift.openedAt')}</th>
                    <th style={{ padding: '0.4rem' }}>{t('shift.closedAt')}</th>
                    <th style={{ padding: '0.4rem' }}>{t('shift.collected')}</th>
                    <th style={{ padding: '0.4rem' }}>{t('shift.counted')}</th>
                    <th style={{ padding: '0.4rem' }}>{t('shift.difference')}</th>
                    <th style={{ padding: '0.4rem' }}>{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((s) => (
                    <tr key={s.id} onClick={() => void openDetail(s)} style={{ cursor: 'pointer', borderTop: '1px solid var(--black-10)' }}>
                      <td style={{ padding: '0.4rem', fontWeight: 700 }}>{s.cashierName ?? '—'}</td>
                      <td style={{ padding: '0.4rem' }}>{s.day ? `${s.day} · ` : ''}{when(s.openedAt)}</td>
                      <td style={{ padding: '0.4rem' }}>{when(s.closedAt)}</td>
                      <td style={{ padding: '0.4rem' }}>{money(s.money?.collected ?? 0)}</td>
                      <td style={{ padding: '0.4rem' }}>{money(s.countedCash)}</td>
                      <td style={{ padding: '0.4rem', fontWeight: 700, color: (s.money?.cashDifference ?? 0) < 0 ? '#a02116' : undefined }}>
                        {money(s.money?.cashDifference ?? null)}
                      </td>
                      <td style={{ padding: '0.4rem' }}>{s.status === 'OPEN' ? t('shift.open') : t('shift.closedStatus')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {sel && (
          <section className="card" style={{ padding: '1rem', marginTop: '1.2rem' }} data-testid="shift-detail">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.05rem' }}>{t('shift.details')} · {sel.cashierName ?? '—'}</strong>
              <button type="button" className="btn btn-ghost" style={{ padding: '0.2rem 0.6rem' }} onClick={() => setSel(null)}>{t('common.close')}</button>
            </div>
            <p className="muted small" style={{ margin: '0.3rem 0 0' }}>
              {when(sel.openedAt)} — {sel.closedAt ? when(sel.closedAt) : t('shift.open')}
              {' · '}{t('shift.device')}: <span dir="ltr">{sel.deviceId}</span>
            </p>
            <p className="small" style={{ margin: '0.3rem 0 0' }}>
              {t('shift.opening')}: <strong>{money(sel.openingCash)}</strong>
              {' · '}{t('shift.counted')}: <strong>{money(sel.countedCash)}</strong>
              {' · '}{t('shift.difference')}: <strong>{money(sel.money?.cashDifference ?? null)}</strong>
            </p>
            {sel.closeNote && <p className="small" style={{ margin: '0.3rem 0 0' }}>{t('shift.closeNote')}: {sel.closeNote}</p>}

            {sel.money && (
              <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginTop: '0.8rem' }}>
                <div>
                  <strong className="small">{t('shift.byMethod')}</strong>
                  {sel.money.byMethod.length === 0 && <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('shift.none')}</p>}
                  {sel.money.byMethod.map((m) => (
                    <div key={m.method} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', padding: '0.15rem 0' }}>
                      <span>{t(`method.${m.method}`)} ({m.count})</span><span>{money(m.amount)}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, borderTop: '1px solid var(--black-22)', marginTop: '0.25rem', paddingTop: '0.25rem' }}>
                    <span>{t('shift.collected')}</span><span>{money(sel.money.collected)}</span>
                  </div>
                </div>
                <div>
                  {/* One block per place: the channel split carries count, amount and
                      share for the owner and manager, and the server sends it only to
                      them. Everyone else gets the same three rows without the share. */}
                  <strong className="small">{t('shift.byType')}</strong>
                  {sel.money.channels ? (
                    <div data-testid="shift-channels">
                      {sel.money.channels.map((c) => (
                        <div key={c.channel} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', padding: '0.15rem 0' }}>
                          <span>
                            {t(`orders.${c.channel === 'DELIVERY' ? 'delivery' : c.channel === 'DINE_IN' ? 'dineIn' : 'pickup'}`)}
                            {' '}<span className="muted small">({c.count} · {c.share}%)</span>
                          </span>
                          <span>{money(c.amount)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    sel.money.byType.map((b) => (
                      <div key={b.type} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', padding: '0.15rem 0' }}>
                        <span>{t(`orders.${b.type === 'DELIVERY' ? 'delivery' : b.type === 'DINE_IN' ? 'dineIn' : 'pickup'}`)} ({b.count})</span><span>{money(b.amount)}</span>
                      </div>
                    ))
                  )}
                  <p className="small" style={{ margin: '0.4rem 0 0' }}>{t('shift.ordersInShift')}: <strong>{sel.money.orders}</strong></p>
                  {!!sel.money.undelivered && (
                    <p className="small" style={{ margin: '0.2rem 0 0', color: '#a02116', fontWeight: 700 }}>{t('shift.undelivered')}: {sel.money.undelivered}</p>
                  )}
                </div>
              </div>
            )}

            {!!sel.clearedTables?.length && (
              <div data-testid="shift-cleared-tables" style={{ marginTop: '0.8rem', borderTop: '1px solid var(--border)', paddingTop: '0.6rem' }}>
                <p style={{ margin: 0, fontWeight: 800, fontSize: '0.9rem' }}>{t('tablesBoard.clearedTitle')}</p>
                {sel.clearedTables.map((c) => (
                  <div key={`${c.tableId}-${c.at}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', fontSize: '0.86rem', padding: '0.15rem 0' }}>
                    <span>{c.tableName}{c.byName ? ` · ${c.byName}` : ''}</span>
                    <span className="muted small">{when(c.at)}</span>
                  </div>
                ))}
              </div>
            )}

            {!!sel.reports?.length && (
              <div style={{ marginTop: '0.8rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" style={{ padding: '0.35rem 0.9rem' }} onClick={() => setQueue(sel.reports ?? [])}>
                  🖨 {t('shift.printReports')}
                </button>
                {printing && <span className="muted small" style={{ alignSelf: 'center' }}>{t('shift.printing').replace('{n}', String(3 - queue.length))}</span>}
              </div>
            )}
          </section>
        )}
      </div>

      {/* A reprint of a shift's reports: three sheets, three jobs. */}
      {sel?.reports?.map((r) => (
        <section key={r.kind} className={`shift-rep shift-rep-${r.kind}`} style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', margin: 0 }}>{t('shift.title')} · {sel.cashierName ?? ''}</h2>
          <p className="small" style={{ margin: '0.2rem 0 0.6rem' }}>
            {new Date(sel.openedAt).toLocaleString(locale)} — {sel.closedAt ? new Date(sel.closedAt).toLocaleString(locale) : ''}
          </p>
          <h3 style={{ fontSize: '1rem', margin: '0.4rem 0' }}>
            {r.kind === 'income' ? t('shift.printIncome') : r.kind === 'items' ? t('shift.printItems') : t('shift.printDrawer')}
          </h3>
          {sel.money && r.kind === 'income' && (
            <>
              {sel.money.byMethod.map((m) => (
                <div key={m.method} style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t(`method.${m.method}`)} ({m.count})</span><span>{money(m.amount)}</span></div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, borderTop: '1px solid var(--black)', marginTop: '0.3rem', paddingTop: '0.3rem' }}>
                <span>{t('shift.collected')}</span><span>{money(sel.money.collected)}</span>
              </div>
            </>
          )}
          {r.kind === 'drawer' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('shift.opening')}</span><span>{money(sel.openingCash)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('method.CASH')}</span><span>{money(sel.money?.byMethod.find((m) => m.method === 'CASH')?.amount ?? 0)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{t('shift.counted')}</span><span>{money(sel.countedCash)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}><span>{t('shift.difference')}</span><span>{money(sel.money?.cashDifference ?? null)}</span></div>
            </>
          )}
          {r.kind === 'items' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '0.8rem', borderBottom: '1px solid var(--black)' }}>
                <span>{t('orders.itemName')}</span><span>{t('shift.qty')} · {t('shift.itemsTotal')}</span>
              </div>
              {r.rows.map((row, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}>
                  <span>{row.name}{row.variantName ? ` · ${row.variantName}` : ''}</span>
                  <span>{row.quantity} · {formatPrice(String(row.amount), r.currency, locale)}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--black)', marginTop: '0.3rem', paddingTop: '0.3rem' }}>
                <span>{t('shift.deliveryFees')}</span><span>{formatPrice(String(r.deliveryFees), r.currency, locale)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                <span>{t('shift.grandTotal')}</span><span>{formatPrice(String(r.grandTotal), r.currency, locale)}</span>
              </div>
            </>
          )}
        </section>
      ))}
    </main>
  );
}
