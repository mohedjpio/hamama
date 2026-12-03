'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { apiFetch } from '../../../../../lib/api';
import { formatPrice } from '../../../../../lib/format';
import { useI18n } from '../../../../../components/I18n';
import { MethodSplit, MiniBars, RankedBars } from '../../../../../components/CourierCharts';

interface Row {
  id: string; orderNumber: number; status: string; address: string | null;
  amountToCollect: number | null; collectedMethod: string | null; paidOnline: boolean;
  assignedAt: string | null; pickupAt: string | null; deliveredAt: string | null; cancelledAt: string | null;
  assignToPickupMin: number | null; onTheRoadMin: number | null; readyToDeliveredMin: number | null;
  delayed: boolean | null;
}
interface CourierSummary {
  userId: string; name: string; delivered: number;
  collected: {
    total: number; cashToHandIn: number;
    methods: { method: string; count: number; amount: number }[];
    paidOnline: { count: number; amount: number };
  };
  timings: Record<'assignToPickup' | 'onTheRoad' | 'readyToDelivered', { average: number | null; slowest: number | null }>;
  delayed: number; delayLimitMinutes: number; activeMinutes: number; ordersPerActiveHour: number | null;
  cancelledAfterAssignment: number;
  chat: { sent: number; medianReplyMinutes: number | null };
  orders: Row[];
}
interface Summary {
  date: string; timezone: string; currency: string; delayLimitMinutes: number;
  totals: { couriers: number; assigned: number; delivered: number; collected: number; unassignedToday: number };
  couriers: CourierSummary[];
}

interface CollectedReport {
  date: string; currency: string;
  methods: { method: string; count: number; amount: number }[];
  totalCollected: number; paidOnline: { count: number; amount: number };
}

const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

export default function CouriersPage() {
  const { id: restaurantId } = useParams<{ id: string }>();
  const router = useRouter();
  const { t, locale } = useI18n();
  const [date, setDate] = useState<string>('');
  const [data, setData] = useState<Summary | null>(null);
  const [report, setReport] = useState<CollectedReport | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const token = () => localStorage.getItem('accessToken') ?? '';

  const load = useCallback(async () => {
    try {
      const q = date ? `?date=${date}` : '';
      const res = await apiFetch<Summary>(`/restaurants/${restaurantId}/couriers/summary${q}`, { token: token() });
      setData(res);
      setDate((cur) => cur || res.date);
      setError('');
      try {
        setReport(await apiFetch<CollectedReport>(
          `/restaurants/${restaurantId}/reports/collected?date=${date || res.date}`, { token: token() }));
      } catch { setReport(null); }
    } catch (e) {
      if ((e as { status?: number }).status === 401) { router.replace('/login'); return; }
      setError(t('couriers.failed'));
    }
  }, [date, restaurantId, router, t]);

  useEffect(() => { void load(); }, [load]);

  const mins = (n: number | null) => (n === null ? t('couriers.notMeasured') : `${n} ${t('couriers.min')}`);
  const money = (n: number) => (data ? formatPrice(String(n), data.currency, locale) : String(n));

  return (
    <main className="team">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div>
          <h1 className="team-title">{t('couriers.title')}</h1>
          <p className="muted">{t('couriers.lead')}</p>
        </div>
        <label className="team-field" style={{ maxWidth: 200 }}>
          {t('couriers.day')}
          <input type="date" dir="ltr" value={date} max={data ? todayIn(data.timezone) : undefined}
            onChange={(e) => setDate(e.target.value)} />
        </label>
      </div>
      {error && <p className="alert-error" role="alert">{error}</p>}

      {data && (
        <>
          <div className="grid-3" style={{ marginTop: '1rem', display: 'grid', gap: '0.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <div className="card"><span className="muted small">{t('couriers.delivered')}</span><h3 style={{ margin: '0.2rem 0 0' }}>{data.totals.delivered}</h3></div>
            <div className="card"><span className="muted small">{t('couriers.collectedTotal')}</span><h3 style={{ margin: '0.2rem 0 0' }}>{money(data.totals.collected)}</h3></div>
            <div className="card"><span className="muted small">{t('couriers.unassigned')}</span><h3 style={{ margin: '0.2rem 0 0' }}>{data.totals.unassignedToday}</h3></div>
          </div>

          {data.couriers.length > 0 && (
            <div style={{ display: 'grid', gap: '0.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(255px, 1fr))', marginTop: '0.7rem' }}>
              <section className="card">
                <span className="muted small">{t('couriers.collectedByMethod')}</span>
                <h3 style={{ margin: '0.15rem 0 0.7rem' }}>{money(report ? report.totalCollected : data.totals.collected)}</h3>
                {(report ? report.methods.length : 0) === 0 && (report?.paidOnline.amount ?? 0) === 0
                  ? <p className="muted small" style={{ margin: 0 }}>{t('couriers.noCollections')}</p>
                  : (
                    <MethodSplit
                      total={report ? report.totalCollected : data.totals.collected}
                      format={money}
                      segments={[
                        ...(report?.methods ?? []).map((m) => ({ label: t(`method.${m.method}`), value: m.amount })),
                        ...(report && report.paidOnline.amount > 0 ? [{ label: t('couriers.paidOnline'), value: report.paidOnline.amount }] : []),
                      ]}
                    />
                  )}
              </section>
              <section className="card">
                <span className="muted small">{t('couriers.chartDeliveredBy')}</span>
                <div style={{ marginTop: '0.7rem' }}>
                  <RankedBars format={(n) => String(n)} items={data.couriers.map((c) => ({ label: c.name, value: c.delivered }))} />
                </div>
              </section>
              <section className="card">
                <span className="muted small">{t('couriers.chartCollectedBy')}</span>
                <div style={{ marginTop: '0.7rem' }}>
                  <RankedBars format={money} items={data.couriers.map((c) => ({ label: c.name, value: c.collected.total }))} />
                </div>
              </section>
            </div>
          )}

          {data.couriers.length === 0 && <p className="muted" style={{ marginTop: '1rem' }}>{t('couriers.noCouriers')}</p>}

          <div style={{ display: 'grid', gap: '0.9rem', marginTop: '1rem' }}>
            {data.couriers.map((c) => (
              <section key={c.userId} className="card">
                <header style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
                  <h2 style={{ margin: 0, fontSize: '1.05rem' }}>{c.name}</h2>
                  <span className="muted small">
                    {c.delivered} {t('couriers.delivered')} · {c.collected.cashToHandIn > 0 ? `${t('couriers.cashToHandIn')}: ${money(c.collected.cashToHandIn)}` : t('couriers.noCash')}
                  </span>
                </header>

                <div style={{ marginTop: '0.75rem' }}>
                  <MiniBars
                    format={mins}
                    items={[
                      { label: t('couriers.assignToPickup'), value: c.timings.assignToPickup.average },
                      { label: t('couriers.onTheRoad'), value: c.timings.onTheRoad.average },
                      { label: t('couriers.readyToDelivered'), value: c.timings.readyToDelivered.average },
                    ]}
                  />
                </div>

                <div style={{ display: 'grid', gap: '0.6rem', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: '0.7rem' }}>
                  <div>
                    <span className="muted small">{t('couriers.collectedTotal')}</span>
                    <div style={{ fontWeight: 800 }}>{money(c.collected.total)}</div>
                    {c.collected.methods.map((m) => (
                      <div key={m.method} className="muted small">{t(`method.${m.method}`)}: {m.count} · {money(m.amount)}</div>
                    ))}
                    <div className="muted small">{t('couriers.paidOnline')}: {c.collected.paidOnline.count} · {money(c.collected.paidOnline.amount)}</div>
                  </div>
                  <div>
                    <span className="muted small">{t('couriers.assignToPickup')}</span>
                    <div style={{ fontWeight: 800 }}>{mins(c.timings.assignToPickup.average)}</div>
                    <div className="muted small">{t('couriers.slowest')}: {mins(c.timings.assignToPickup.slowest)}</div>
                    <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('couriers.assignToPickupHint')}</p>
                  </div>
                  <div>
                    <span className="muted small">{t('couriers.onTheRoad')}</span>
                    <div style={{ fontWeight: 800 }}>{mins(c.timings.onTheRoad.average)}</div>
                    <div className="muted small">{t('couriers.slowest')}: {mins(c.timings.onTheRoad.slowest)}</div>
                    <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('couriers.onTheRoadHint')}</p>
                  </div>
                  <div>
                    <span className="muted small">{t('couriers.readyToDelivered')}</span>
                    <div style={{ fontWeight: 800 }}>{mins(c.timings.readyToDelivered.average)}</div>
                    <div className="muted small">{t('couriers.slowest')}: {mins(c.timings.readyToDelivered.slowest)}</div>
                    <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('couriers.readyToDeliveredHint')}</p>
                  </div>
                  <div>
                    <span className="muted small">{t('couriers.delayed')}</span>
                    <div style={{ fontWeight: 800, color: c.delayed > 0 ? '#b45309' : undefined }}>
                      {c.delayed} <span className="muted small">/ {c.delayLimitMinutes} {t('couriers.min')}</span>
                    </div>
                    <div className="muted small">
                      {t('couriers.ordersPerHour')}: {c.activeMinutes >= 10 ? (c.ordersPerActiveHour ?? t('couriers.notMeasured')) : t('couriers.notMeasured')}
                    </div>
                    <p className="muted small" style={{ margin: '0.2rem 0 0' }}>{t('couriers.ordersPerHourHint')}</p>
                  </div>
                  <div>
                    <span className="muted small">{t('couriers.chat')}</span>
                    <div style={{ fontWeight: 800 }}>{c.chat.sent}</div>
                    <div className="muted small">{t('couriers.medianReply')}: {mins(c.chat.medianReplyMinutes)}</div>
                    <div className="muted small">{t('couriers.cancelledAfter')}: {c.cancelledAfterAssignment}</div>
                  </div>
                </div>

                <button type="button" className="btn btn-ghost" style={{ marginTop: '0.7rem', padding: '0.25rem 0.7rem', fontSize: '0.85rem' }}
                  onClick={() => setOpen((cur) => (cur === c.userId ? null : c.userId))}>
                  {open === c.userId ? t('couriers.hideOrders') : `${t('couriers.showOrders')} (${c.orders.length})`}
                </button>

                {open === c.userId && (
                  <div style={{ overflowX: 'auto', marginTop: '0.6rem' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                      <thead>
                        <tr className="muted small" style={{ textAlign: 'start' }}>
                          <th style={{ textAlign: 'start', padding: '0.3rem' }}>#</th>
                          <th style={{ textAlign: 'start', padding: '0.3rem' }}>{t('couriers.address')}</th>
                          <th style={{ textAlign: 'start', padding: '0.3rem' }}>{t('couriers.assignToPickup')}</th>
                          <th style={{ textAlign: 'start', padding: '0.3rem' }}>{t('couriers.onTheRoad')}</th>
                          <th style={{ textAlign: 'start', padding: '0.3rem' }}>{t('couriers.readyToDelivered')}</th>
                          <th style={{ textAlign: 'start', padding: '0.3rem' }}>{t('couriers.money')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.orders.map((o) => (
                          <tr key={o.id} style={{ borderTop: '1px solid #00000010' }}>
                            <td style={{ padding: '0.3rem', fontWeight: 700 }}>
                              #{o.orderNumber}
                              {o.delayed && <span style={{ color: '#b45309', marginInlineStart: '0.3rem' }}>⚠</span>}
                              {o.status === 'CANCELLED' && <span className="muted small"> ({t('orders.status.CANCELLED')})</span>}
                            </td>
                            <td style={{ padding: '0.3rem' }}>{o.address ?? '—'}</td>
                            <td style={{ padding: '0.3rem' }}>{mins(o.assignToPickupMin)}</td>
                            <td style={{ padding: '0.3rem' }}>{mins(o.onTheRoadMin)}</td>
                            <td style={{ padding: '0.3rem' }}>{mins(o.readyToDeliveredMin)}</td>
                            <td style={{ padding: '0.3rem' }}>
                              {o.collectedMethod
                                ? `${t(`method.${o.collectedMethod}`)} · ${money(o.amountToCollect ?? 0)}`
                                : o.paidOnline ? t('couriers.paidOnline') : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
