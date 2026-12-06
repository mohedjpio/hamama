'use client';

export interface AppliedRow {
  orderId: string; orderNumber: number; at: string; appliedBy: string | null;
  presetName: string | null; manual: boolean; kind: 'AMOUNT' | 'PERCENT' | null;
  value: number; amount: number; reason: string | null; collected: boolean;
}
export interface Report {
  from: string; to: string; timezoneOffsetMinutes: number; currency: string;
  count: number; totalDiscount: number;
  byDay: { date: string; count: number; amount: number }[];
  rows: AppliedRow[];
}

/**
 * ما تم منحه فعلاً: the date range, the totals and the per-order table of every
 * discount given. Rendered from the report the page fetched; the range inputs
 * are the page's state, passed down.
 */
export default function DiscountsApplied({
  from, to, today, setFrom, setTo, report, money, t, locale,
}: {
  from: string; to: string; today: string;
  setFrom: (v: string) => void; setTo: (v: string) => void;
  report: Report | null;
  money: (n: number) => React.ReactNode;
  t: (k: string) => string;
  locale: string;
}) {
  return (
      <section className="card" style={{ padding: '0.9rem 1rem', marginTop: '0.7rem' }} data-testid="discounts-applied">
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '1.05rem' }}>{t('discounts.applied')}</strong>
          <span style={{ marginInlineStart: 'auto', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
            <label className="muted small">{t('discounts.from')}</label>
            <input className="input" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} style={{ padding: '0.3rem 0.5rem' }} />
            <label className="muted small">{t('discounts.to')}</label>
            <input className="input" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} style={{ padding: '0.3rem 0.5rem' }} />
          </span>
        </div>

        {report && (
          <>
            <div style={{ display: 'flex', gap: '1.6rem', marginTop: '0.6rem', flexWrap: 'wrap' }}>
              <div>
                <div className="muted small">{t('discounts.total')}</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800 }} data-testid="discounts-total">{money(report.totalDiscount)}</div>
              </div>
              <div>
                <div className="muted small">{t('discounts.count')}</div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800 }}>{report.count}</div>
              </div>
              {report.byDay.length > 1 && (
                <div>
                  <div className="muted small">{t('discounts.days')}</div>
                  <div className="small">
                    {report.byDay.map((d) => `${d.date}: ${money(d.amount)}`).join(' · ')}
                  </div>
                </div>
              )}
            </div>

            {report.rows.length === 0 ? (
              <p className="muted small" style={{ marginTop: '0.7rem' }}>{t('discounts.empty')}</p>
            ) : (
              <div style={{ overflowX: 'auto', marginTop: '0.7rem' }}>
                <table className="small" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'start', color: '#00000088' }}>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.order')}</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.preset')}</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.value')}</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.amountOff')}</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.who')}</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.reason')}</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>{t('discounts.when')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={r.orderId} data-testid={`applied-${r.orderNumber}`} style={{ borderTop: '1px solid var(--black-10)' }}>
                        <td style={{ padding: '0.35rem 0.4rem', fontWeight: 700 }}>#{r.orderNumber}</td>
                        <td style={{ padding: '0.35rem 0.4rem' }}>{r.presetName ?? <span className="muted">{t('discounts.manual')}</span>}</td>
                        <td style={{ padding: '0.35rem 0.4rem' }}>{r.kind === 'PERCENT' ? `${r.value}%` : money(r.value)}</td>
                        <td style={{ padding: '0.35rem 0.4rem', fontWeight: 800, color: 'var(--green-600)' }}>-{money(r.amount)}</td>
                        <td style={{ padding: '0.35rem 0.4rem' }}>{r.appliedBy ?? '-'}</td>
                        <td style={{ padding: '0.35rem 0.4rem', opacity: 0.75 }}>{r.reason ?? '-'}</td>
                        <td style={{ padding: '0.35rem 0.4rem', opacity: 0.75 }}>
                          {new Date(r.at).toLocaleString(locale === 'ar' ? 'ar-EG' : locale)}
                          {r.collected ? ` · ${t('discounts.collected')}` : ` · ${t('discounts.notCollected')}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
  );
}
