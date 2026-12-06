'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { intlLocale } from '../../../../../lib/i18n';
import { getDeviceId } from '../../../../../lib/device';
import { useI18n } from '../../../../../components/I18n';

type MethodName = 'CASH' | 'CARD' | 'INSTAPAY' | 'EWALLET' | 'ONLINE';

interface Money {
  byMethod: { method: MethodName; count: number; amount: number }[];
  byType: { type: 'DELIVERY' | 'PICKUP' | 'DINE_IN'; count: number; amount: number }[];
  collected: number;
  orders: number;
  cashDifference: number | null;
  undelivered: number;
}
interface IncomeReport {
  kind: 'income'; cashierName: string | null; openedAt: string; closedAt: string | null;
  byMethod: Money['byMethod']; byType: Money['byType']; collected: number; orders: number; currency: string;
}
interface ItemsReport {
  kind: 'items'; cashierName: string | null; openedAt: string; closedAt: string | null;
  rows: { name: string; variantName: string | null; quantity: number; amount: number }[];
  deliveryFees: number; itemsTotal: number; grandTotal: number; orderCount: number; currency: string;
}
interface DrawerReport {
  kind: 'drawer'; cashierName: string | null; openedAt: string; closedAt: string | null;
  openingCash: number; cashCollected: number; expected: number; countedCash: number | null;
  difference: number | null; currency: string;
}
type Report = IncomeReport | ItemsReport | DrawerReport;

interface CarryPreview {
  orders: number; total: number;
  tables: { tableId: string | null; name: string; orders: number; total: number }[];
}

interface Shift {
  id: string; userId: string; deviceId: string; cashierName: string | null; status: 'OPEN' | 'CLOSED';
  /** The server says whether this shift is the caller's own. */ mine?: boolean;
  openedAt: string; closedAt: string | null; openingCash: number; countedCash: number | null; closeNote: string | null;
  money?: Money; reports?: Report[];
}

const PRINT_CSS = `
/* The report sheets exist only for the printer. */
.shift-rep { display: none; }
@media print {
  .shift-screen { display: none !important; }
  .shift-rep { display: none; }
  body[data-print-report="income"] .shift-rep-income,
  body[data-print-report="items"] .shift-rep-items,
  body[data-print-report="drawer"] .shift-rep-drawer { display: block; }
}
`;

/**
 * The cashier's shift screen. The shift lives on the server, so closing the
 * browser or walking away does not end it: it ends when he presses
 * "إقفال الشيفت". Closing prints three reports as three separate jobs.
 */
export default function ShiftClient({ initialName }: { initialName: string | null }) {
  const params = useParams<{ id: string }>();
  const restaurantId = params.id;
  const router = useRouter();
  const token = () => localStorage.getItem('accessToken')!;
  const { t, locale } = useI18n();

  const [current, setCurrent] = useState<Shift | null>(null);
  const [closed, setClosed] = useState<Shift | null>(null);
  const [carry, setCarry] = useState<CarryPreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // The cashier's own name comes from the server; the shift itself is device
  // scoped (the device id lives in this browser), so it still loads here.
  const [name, setName] = useState(initialName ?? '');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [openingCash, setOpeningCash] = useState('');
  const [countedCash, setCountedCash] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  // One print job at a time: the browser's dialog blocks until it is dismissed.
  const [queue, setQueue] = useState<Report[]>([]);
  const [printing, setPrinting] = useState<Report | null>(null);

  const load = useCallback(async () => {
    try {
      const who = await apiFetch<{ user?: { id: string; name: string }; id?: string; name?: string }>('/auth/me', { token: token() }).catch(() => null);
      const name = who?.user?.name ?? who?.name;
      if (name) setName((n) => n || name);
    } catch { /* the form still works without the prefill */ }
    try {
      const cur = await apiFetch<Shift | null>(`/restaurants/${restaurantId}/shifts/current?deviceId=${encodeURIComponent(getDeviceId())}`, { token: token() });
      if (cur) {
        const full = await apiFetch<Shift>(`/restaurants/${restaurantId}/shifts/${cur.id}`, { token: token() }).catch(() => cur);
        // the detail view carries the money; `mine` comes from the current-shift answer
        setCurrent({ ...full, mine: cur.mine });
        // What closing would carry over, read with the same rule the close uses.
        setCarry(cur.mine
          ? await apiFetch<CarryPreview>(`/restaurants/${restaurantId}/shifts/${cur.id}/carry-preview`, { token: token() }).catch(() => null)
          : null);
      } else { setCurrent(null); setCarry(null); }
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    } finally { setLoaded(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);
  // One load per restaurant: `t` is a new function each render and must not re-trigger it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [restaurantId]);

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

  const start = async () => {
    setErr(''); setMsg(''); setBusy(true);
    try {
      await apiFetch(`/restaurants/${restaurantId}/shifts/open`, {
        method: 'POST', token: token(),
        body: JSON.stringify({
          deviceId: getDeviceId(), name: name.trim(), phone: phone.trim(), pin: pin.trim(),
          ...(openingCash ? { openingCash: Number(openingCash) } : {}),
        }),
      });
      setPin(''); setMsg(t('shift.opened'));
      await load();
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
    } finally { setBusy(false); }
  };

  const close = async () => {
    if (!current) return;
    setErr(''); setMsg(''); setBusy(true);
    try {
      const res = await apiFetch<Shift & { reports: Report[] }>(`/restaurants/${restaurantId}/shifts/${current.id}/close`, {
        method: 'POST', token: token(),
        body: JSON.stringify({
          ...(countedCash ? { countedCash: Number(countedCash) } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setCountedCash(''); setNote(''); setConfirming(false); setCarry(null);
      setMsg(t('shift.closed'));
      setClosed(res);
      setCurrent(null);
      // Three reports, three jobs, in this order.
      setQueue(res.reports ?? []);
    } catch (e) {
      setErr(t(`errors.${(e as { code?: string }).code ?? 'GENERIC'}`));
      await load();
    } finally { setBusy(false); }
  };

  const money = (v: number | null, cur = 'EGP') => (v === null ? '—' : formatPrice(String(v), cur, locale));
  // Counts read in the page's own digits, the same as the money above.
  const num = (n: number) => new Intl.NumberFormat(intlLocale(locale)).format(n);
  const mine = current?.mine === true;
  const blocked = (current?.money?.undelivered ?? 0) > 0;
  const shown = closed ?? current;

  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: '1.2rem 1rem 4rem' }}>
      <style>{PRINT_CSS}</style>

      <div className="shift-screen">
        <h1 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0 }}>{t('shift.title')}</h1>
        <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('shift.lead')}</p>

        {msg && <p role="status" style={{ background: 'var(--green-600)', color: 'var(--white)', borderRadius: 10, padding: '0.5rem 0.8rem', marginTop: '0.8rem', fontWeight: 700 }}>{msg}</p>}
        {err && <p role="alert" style={{ color: 'var(--red-600)', marginTop: '0.8rem', fontWeight: 700 }}>{err}</p>}
        {!loaded && <p className="muted small" style={{ marginTop: '0.8rem' }}>{t('common.loading')}</p>}

        {loaded && !current && !closed && (
          <section className="card" style={{ padding: '1rem', marginTop: '0.9rem' }}>
            <strong style={{ fontSize: '1.05rem' }}>{t('shift.startTitle')}</strong>
            <div style={{ display: 'grid', gap: '0.5rem', marginTop: '0.7rem' }}>
              <label className="small">{t('shift.name')} *
                <input className="input" style={{ width: '100%' }} value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="small">{t('shift.phone')} *
                <input className="input" style={{ width: '100%' }} dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="small">{t('shift.pin')} *
                <input className="input" style={{ width: '100%' }} dir="ltr" inputMode="numeric" type="password" maxLength={8}
                  value={pin} onChange={(e) => setPin(e.target.value)} />
              </label>
              <label className="small">{t('shift.openingCash')} ({t('shift.optional')})
                <input className="input" style={{ width: '100%' }} dir="ltr" inputMode="decimal" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} />
              </label>
            </div>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void start()}
              style={{ width: '100%', padding: '0.7rem', marginTop: '0.8rem', fontSize: '1rem' }}>
              {busy ? t('common.busy') : t('shift.start')}
            </button>
            <p className="muted small" style={{ margin: '0.5rem 0 0', fontSize: '0.76rem' }}>{t('shift.pinHint')}</p>
          </section>
        )}

        {loaded && current && (
          <section className="card" style={{ padding: '1rem', marginTop: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '1.05rem' }}>{mine ? t('shift.yours') : `${t('shift.other')} ${current.cashierName ?? ''}`}</strong>
              <span className="chip" style={{ alignSelf: 'center' }}>{t('shift.open')}</span>
            </div>
            <p className="muted small" style={{ margin: '0.3rem 0 0' }}>
              {t('shift.since')} {new Date(current.openedAt).toLocaleString(locale)}
              {current.openingCash > 0 && ` · ${t('shift.openingCash')} ${money(current.openingCash)}`}
            </p>

            {current.money && (
              <div style={{ marginTop: '0.7rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.05rem' }}>
                  <span>{t('shift.collectedSoFar')}</span>
                  <span>{money(current.money.collected)}</span>
                </div>
                <p className="muted small" style={{ margin: '0.15rem 0 0' }}>{current.money.orders} {t('orders.ordersCount')}</p>
                {current.money.byMethod.map((m) => (
                  <div key={m.method} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', padding: '0.2rem 0', borderBottom: '1px solid var(--black-10)' }}>
                    <span>{t(`method.${m.method}`)} <span className="muted small">({m.count})</span></span>
                    <span>{money(m.amount)}</span>
                  </div>
                ))}
              </div>
            )}

            {mine && (
              <div style={{ marginTop: '0.9rem', borderTop: '1px solid #00000018', paddingTop: '0.7rem' }}>
                <div style={{ display: 'grid', gap: '0.5rem' }}>
                  <label className="small">{t('shift.countedCash')} ({t('shift.optional')})
                    <input className="input" style={{ width: '100%' }} dir="ltr" inputMode="decimal" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} />
                  </label>
                  <label className="small">{t('shift.note')} ({t('shift.optional')})
                    <input className="input" style={{ width: '100%' }} value={note} onChange={(e) => setNote(e.target.value)} />
                  </label>
                </div>
                {blocked && (
                  <p role="alert" style={{ margin: '0.7rem 0 0', background: '#fef2f2', border: '1px solid var(--red-55)', color: '#a02116', borderRadius: 10, padding: '0.55rem 0.75rem', fontSize: '0.85rem', fontWeight: 700 }}>
                    {t('shift.undeliveredBlocked')} ({current?.money?.undelivered})
                  </p>
                )}
                {carry && carry.orders > 0 && (
                  <div data-testid="shift-carry-preview"
                    style={{ marginTop: '0.8rem', border: '1px solid #00000018', borderRadius: 10, padding: '0.6rem 0.75rem' }}>
                    <strong style={{ fontSize: '0.92rem' }}>{t('shift.openTables')}</strong>
                    {carry.tables.map((tb) => (
                      <div key={tb.tableId ?? tb.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', padding: '0.2rem 0', borderBottom: '1px solid var(--black-10)' }}>
                        <span>{tb.name} <span className="muted small">({num(tb.orders)})</span></span>
                        <span>{money(tb.total)}</span>
                      </div>
                    ))}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, marginTop: '0.35rem' }}>
                      <span>{t('shift.carryTotal')}</span><span>{money(carry.total)}</span>
                    </div>
                    <p className="small" style={{ margin: '0.4rem 0 0', color: '#7a4a12' }}>{t('shift.carryNotice')}</p>
                  </div>
                )}
                {confirming ? (
                  <div data-testid="shift-close-confirm"
                    style={{ marginTop: '0.7rem', border: '1px solid #9d3d1355', borderRadius: 10, padding: '0.7rem', background: '#fff7f2' }}>
                    <strong style={{ fontSize: '0.95rem' }}>{t('shift.confirmClose')}</strong>
                    <p className="small" style={{ margin: '0.3rem 0 0' }}>
                      {carry && carry.orders > 0
                        ? t('shift.confirmCloseCarry').replace('{n}', num(carry.orders))
                        : t('shift.confirmCloseEmpty')}
                    </p>
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
                      <button type="button" className="btn btn-primary" disabled={busy || blocked} onClick={() => void close()}
                        style={{ flex: 1, padding: '0.6rem', background: blocked ? '#b9a49a' : 'var(--accent-strong)', cursor: blocked ? 'not-allowed' : 'pointer' }}>
                        {busy ? t('common.busy') : t('shift.confirmYes')}
                      </button>
                      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setConfirming(false)}
                        style={{ flex: 1, padding: '0.6rem' }}>
                        {t('shift.confirmNo')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="btn btn-primary" disabled={busy || blocked} onClick={() => setConfirming(true)}
                    style={{ width: '100%', padding: '0.7rem', marginTop: '0.7rem', background: blocked ? '#b9a49a' : 'var(--accent-strong)', cursor: blocked ? 'not-allowed' : 'pointer' }}>
                    {busy ? t('common.busy') : t('shift.close')}
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {loaded && shown?.reports && shown.reports.length > 0 && (
          <section className="card" style={{ padding: '1rem', marginTop: '0.9rem' }} data-testid="shift-reports">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <strong>{t('shift.printReports')}</strong>
              <button type="button" className="btn btn-primary" style={{ padding: '0.4rem 0.9rem' }}
                onClick={() => setQueue(shown.reports ?? [])}>
                🖨 {t('shift.printReports')}
              </button>
            </div>
            {printing && <p className="muted small" style={{ margin: '0.4rem 0 0' }}>{t('shift.printing').replace('{n}', String(3 - queue.length))}</p>}
            <ul style={{ listStyle: 'none', padding: 0, margin: '0.6rem 0 0' }}>
              {shown.reports.map((r) => (
                <li key={r.kind} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', borderBottom: '1px solid var(--black-10)' }}>
                  <span>{r.kind === 'income' ? t('shift.printIncome') : r.kind === 'items' ? t('shift.printItems') : t('shift.printDrawer')}</span>
                  <button type="button" className="btn btn-ghost" style={{ padding: '0.15rem 0.55rem', fontSize: '0.8rem' }} onClick={() => setQueue([r])}>
                    {t('shift.print')}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {loaded && (
          <button type="button" className="btn btn-ghost" style={{ marginTop: '0.8rem' }}
            onClick={() => router.push(`/dashboard/restaurants/${restaurantId}/orders`)}>
            {t('shift.backToOrders')}
          </button>
        )}
      </div>

      {/* Each report is its own sheet: only one is visible per print job. */}
      {shown?.reports?.map((r) => (
        <section key={r.kind} className={`shift-rep shift-rep-${r.kind}`} style={{ padding: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', margin: 0 }}>{t('shift.title')} · {r.cashierName ?? ''}</h2>
          <p className="small" style={{ margin: '0.2rem 0 0.6rem' }}>
            {new Date(r.openedAt).toLocaleString(locale)} — {r.closedAt ? new Date(r.closedAt).toLocaleString(locale) : ''}
          </p>
          {r.kind === 'income' && (
            <>
              <h3 style={{ fontSize: '1rem', margin: '0.6rem 0 0.3rem' }}>{t('shift.printIncome')}</h3>
              {r.byMethod.map((m) => (
                <div key={m.method} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}>
                  <span>{t(`method.${m.method}`)} ({m.count})</span><span>{money(m.amount, r.currency)}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, borderTop: '1px solid var(--black)', marginTop: '0.3rem', paddingTop: '0.3rem' }}>
                <span>{t('shift.collected')}</span><span>{money(r.collected, r.currency)}</span>
              </div>
              {r.byType.map((b) => (
                <div key={b.type} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.1rem 0' }}>
                  <span>{t(`orders.${b.type === 'DELIVERY' ? 'delivery' : b.type === 'DINE_IN' ? 'dineIn' : 'pickup'}`)} ({b.count})</span><span>{money(b.amount, r.currency)}</span>
                </div>
              ))}
            </>
          )}
          {r.kind === 'items' && (
            <>
              <h3 style={{ fontSize: '1rem', margin: '0.6rem 0 0.3rem' }}>{t('shift.printItems')}</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '0.8rem', borderBottom: '1px solid var(--black)' }}>
                <span>{t('orders.itemName')}</span><span>{t('shift.qty')} · {t('shift.itemsTotal')}</span>
              </div>
              {r.rows.map((row, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}>
                  <span>{row.name}{row.variantName ? ` · ${row.variantName}` : ''}</span>
                  <span>{row.quantity} · {money(row.amount, r.currency)}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--black)', marginTop: '0.3rem', paddingTop: '0.3rem' }}>
                <span>{t('shift.deliveryFees')}</span><span>{money(r.deliveryFees, r.currency)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800 }}>
                <span>{t('shift.grandTotal')}</span><span>{money(r.grandTotal, r.currency)}</span>
              </div>
            </>
          )}
          {r.kind === 'drawer' && (
            <>
              <h3 style={{ fontSize: '1rem', margin: '0.6rem 0 0.3rem' }}>{t('shift.printDrawer')}</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}><span>{t('shift.opening')}</span><span>{money(r.openingCash, r.currency)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}><span>{t('method.CASH')}</span><span>{money(r.cashCollected, r.currency)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0', borderTop: '1px solid var(--black)', marginTop: '0.2rem', paddingTop: '0.3rem' }}><span>{t('shift.expected')}</span><span>{money(r.expected, r.currency)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0.15rem 0' }}><span>{t('shift.counted')}</span><span>{money(r.countedCash, r.currency)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, padding: '0.15rem 0' }}><span>{t('shift.difference')}</span><span>{money(r.difference, r.currency)}</span></div>
            </>
          )}
        </section>
      ))}
    </main>
  );
}
