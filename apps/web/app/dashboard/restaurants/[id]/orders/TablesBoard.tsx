'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../../../../lib/api';
import { useI18n } from '../../../../../components/I18n';
import { formatPrice } from '../../../../../lib/format';

interface BoardOrder {
  id: string; orderNumber: number; guestName: string; total: string;
  status: string; createdAt: string; queued: boolean; collected: boolean;
}
interface BoardTable {
  id: string; name: string; capacity: number | null;
  state: 'FREE' | 'BUSY' | 'OWING' | 'WAITING';
  orders: BoardOrder[]; openCount: number; openTotal: string; owedTotal: string; waitingForShift: boolean;
}

/**
 * The floor, next to the order board: every table with what is still open on it.
 * Restaurant-wide, so a table order shows on every till. It refreshes itself
 * every 15 seconds while the tab is visible, and on demand from the refresh button.
 */
export default function TablesBoard({ restaurantId }: { restaurantId: string }) {
  const { t, locale } = useI18n();
  const token = () => localStorage.getItem('accessToken')!;
  const [data, setData] = useState<{ shiftOpen: boolean; currency: string; tables: BoardTable[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [clearing, setClearing] = useState('');
  const [notice, setNotice] = useState<{ tableId: string; text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiFetch(`/restaurants/${restaurantId}/tables/board`, { token: token() }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [restaurantId]);

  useEffect(() => {
    void load();
    // Nothing to do while the tab is in the background; catch up when it returns.
    const id = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15000);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  /**
   * The party has left: close the table's open session. The server refuses while
   * anything on it is still owed, and says how much, so the cashier collects first
   * instead of quietly wiping the debt off the floor.
   */
  async function clearTable(table: BoardTable) {
    setClearing(table.id);
    setNotice(null);
    try {
      const res = await apiFetch<{ cleared: boolean }>(`/restaurants/${restaurantId}/tables/${table.id}/clear`,
        { method: 'POST', token: token() });
      setNotice({ tableId: table.id, text: res.cleared ? t('tablesBoard.cleared') : t('tablesBoard.alreadyFree'), ok: true });
      await load();
    } catch (e) {
      const err = e as { code?: string; details?: { amount?: string; currency?: string } };
      const amount = err.details?.amount
        ? formatPrice(String(err.details.amount), String(err.details.currency ?? data?.currency ?? 'EGP'), locale)
        : '';
      setNotice({
        tableId: table.id,
        text: err.code === 'TABLE_OWES_MONEY' ? t('tablesBoard.owesMoney').replace('{amount}', amount) : t(`errors.${err.code ?? 'GENERIC'}`),
        ok: false,
      });
    } finally {
      setClearing('');
    }
  }

  if (!data) {
    return <p className="muted small" style={{ marginTop: '1rem' }}>{failed ? t('tablesBoard.failed') : t('tablesBoard.loading')}</p>;
  }

  return (
    <section data-testid="tables-board" style={{ marginTop: '0.9rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <span style={{
          fontSize: '0.82rem', fontWeight: 700, borderRadius: 999, padding: '0.2rem 0.7rem',
          background: data.shiftOpen ? '#15803d14' : '#9d3d1314',
          color: data.shiftOpen ? 'var(--green-600)' : 'var(--accent-strong)',
        }}>
          {data.shiftOpen ? t('tablesBoard.shiftOpen') : t('tablesBoard.shiftClosed')}
        </span>
        <button type="button" className="btn btn-ghost" onClick={() => void load()}>{t('tablesBoard.refresh')}</button>
      </div>

      {data.tables.length === 0 && (
        <p className="muted small" style={{ marginTop: '1rem' }}>{t('tablesBoard.empty')}</p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.7rem', marginTop: '0.7rem' }}>
        {data.tables.map((table) => {
          // Owing money outranks busy: a table that is done but unpaid must be seen.
          const state = table.state === 'OWING'
            ? { label: t('tablesBoard.owing'), bg: '#c0392b14', fg: 'var(--red-600)' }
            : table.state === 'WAITING'
              ? { label: t('tablesBoard.waiting'), bg: '#b9770e14', fg: 'var(--amber-600)' }
              : table.state === 'BUSY'
                ? { label: t('tablesBoard.busy'), bg: 'var(--accent-14)', fg: 'var(--accent)' }
                : { label: t('tablesBoard.free'), bg: '#15803d14', fg: 'var(--green-600)' };
          return (
            <article key={table.id} className="card" data-testid={`table-${table.name}`}
              style={{ padding: '0.8rem 0.9rem', borderInlineStart: `4px solid ${state.fg}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem' }}>
                <strong style={{ fontSize: '1.05rem' }}>{table.name}</strong>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, borderRadius: 999, padding: '0.15rem 0.55rem', background: state.bg, color: state.fg }}>
                  {state.label}
                </span>
              </div>
              {table.capacity ? (
                <p className="muted small" style={{ margin: '0.15rem 0 0' }}>
                  {t('tablesBoard.seats').replace('{n}', String(table.capacity))}
                </p>
              ) : null}
              {table.openCount === 0 ? (
                <p className="muted small" style={{ margin: '0.5rem 0 0' }}>{t('tablesBoard.nothing')}</p>
              ) : (
                <>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '0.5rem 0 0' }}>
                    {table.orders.map((o) => (
                      <li key={o.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', fontSize: '0.85rem', padding: '0.2rem 0', borderBottom: '1px solid var(--black-10)' }}>
                        <span style={{ minWidth: 0 }}>
                          <strong>#{o.orderNumber}</strong> {o.guestName}
                          {o.queued && <span style={{ color: 'var(--amber-600)', fontWeight: 700 }}> · {t('tablesBoard.held')}</span>}
                          {o.collected && <span style={{ color: 'var(--green-800)', fontWeight: 700 }}> · {t('tablesBoard.paid')}</span>}
                        </span>
                        <span style={{ whiteSpace: 'nowrap' }}>{formatPrice(o.total, data.currency, locale)}</span>
                      </li>
                    ))}
                  </ul>
                  <p style={{ margin: '0.45rem 0 0', fontSize: '0.85rem', fontWeight: 800, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{t('tablesBoard.openTotal')}</span>
                    <span>{formatPrice(table.openTotal, data.currency, locale)}</span>
                  </p>
                  {table.state === 'OWING' && (
                    <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', fontWeight: 800, display: 'flex', justifyContent: 'space-between', color: 'var(--red-600)' }}>
                      <span>{t('tablesBoard.owed')}</span>
                      <span>{formatPrice(table.owedTotal, data.currency, locale)}</span>
                    </p>
                  )}
                  <button type="button" className="btn btn-ghost" data-testid={`clear-${table.name}`}
                    style={{ marginTop: '0.5rem', padding: '0.3rem 0.8rem' }}
                    disabled={clearing === table.id} onClick={() => void clearTable(table)}>
                    {clearing === table.id ? t('tablesBoard.clearing') : t('tablesBoard.clear')}
                  </button>
                  {notice?.tableId === table.id && (
                    <p role={notice.ok ? 'status' : 'alert'} data-testid={`clear-note-${table.name}`}
                      style={{ margin: '0.35rem 0 0', fontSize: '0.82rem', fontWeight: 700, color: notice.ok ? 'var(--green-600)' : 'var(--red-600)' }}>
                      {notice.text}
                    </p>
                  )}
                </>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
