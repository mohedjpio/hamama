// Shared summary formatting for the baseline benchmarks.
// k6 writes the machine-readable result to /tmp/k6-<TAG>.json and a compact
// table to stdout so each run's numbers can be read without post-processing.

const NAMES = [
  'public-menu',
  'public-order-create',
  'dashboard-restaurant',
  'dashboard-analytics-orders',
  'dashboard-analytics-overview',
  'dashboard-orders',
];

export function buildOptions(levels, holdSeconds) {
  const scenarios = {};
  const thresholds = {};
  let t = 0;
  for (const vus of levels) {
    scenarios[`v${vus}`] = {
      executor: 'constant-vus',
      vus,
      duration: `${holdSeconds}s`,
      startTime: `${t}s`,
      gracefulStop: '2s',
      tags: { level: String(vus) },
    };
    // Informational thresholds: they never fail the run, they only make k6
    // materialise the per-level sub-metrics in the summary data.
    thresholds[`http_req_duration{level:${vus}}`] = ['p(95)>=0'];
    thresholds[`http_reqs{level:${vus}}`] = ['count>=0'];
    thresholds[`http_req_failed{level:${vus}}`] = ['rate>=0'];
    t += holdSeconds;
  }
  for (const nm of NAMES) {
    thresholds[`http_req_duration{name:${nm}}`] = ['p(95)>=0'];
  }
  for (const code of [200, 201, 202, 400, 401, 404, 429, 500]) {
    thresholds[`http_status{code:${code}}`] = ['count>=0'];
  }
  for (const cls of ['2xx', '3xx', '4xx', '5xx']) {
    thresholds[`status_class{class:${cls}}`] = ['count>=0'];
  }
  return {
    scenarios,
    thresholds,
    summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  };
}

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

function padL(s, n) {
  s = String(s);
  return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}

const num = (v) => (v === undefined || v === null ? '-' : String(Math.round(v * 10) / 10));

export function report(data, levels, holdSeconds, label) {
  const m = data.metrics;
  const lines = [];
  lines.push(`== ${label} ==`);
  lines.push(
    pad('VUs', 5) + padL('requests', 10) + padL('req/s', 9) + padL('p50ms', 9) +
      padL('p95ms', 9) + padL('p99ms', 9) + padL('maxms', 9) + padL('err%', 7),
  );
  for (const vus of levels) {
    const d = (m[`http_req_duration{level:${vus}}`] || {}).values || {};
    const reqs = ((m[`http_reqs{level:${vus}}`] || {}).values || {}).count || 0;
    const err = ((m[`http_req_failed{level:${vus}}`] || {}).values || {}).rate;
    lines.push(
      pad(vus, 5) + padL(reqs, 10) + padL(num(reqs / holdSeconds), 9) + padL(num(d.med), 9) +
        padL(num(d['p(95)']), 9) + padL(num(d['p(99)']), 9) + padL(num(d.max), 9) +
        padL(err === undefined ? '-' : (err * 100).toFixed(2), 7),
    );
  }
  lines.push('per endpoint (all levels):');
  lines.push(pad('endpoint', 30) + padL('reqs', 8) + padL('p50ms', 9) + padL('p95ms', 9) + padL('p99ms', 9));
  for (const nm of NAMES) {
    const d = (m[`http_req_duration{name:${nm}}`] || {}).values;
    if (!d) continue;
    lines.push(pad(nm, 30) + padL(Math.round(d.count || 0), 8) + padL(num(d.med), 9) + padL(num(d['p(95)']), 9) + padL(num(d['p(99)']), 9));
  }
  const codes = [];
  for (const code of [200, 201, 202, 400, 401, 404, 429, 500]) {
    const c = ((m[`http_status{code:${code}}`] || {}).values || {}).count;
    if (c) codes.push(`${code}:${c}`);
  }
  const total = ((m.http_reqs || {}).values || {}).count || 0;
  const overall = ((m.http_req_duration || {}).values) || {};
  lines.push(`total requests: ${total}  statuses: ${codes.join(' ') || 'none'}`);
  lines.push(
    `overall p50=${Math.round(overall.med || 0)}ms p95=${Math.round(overall['p(95)'] || 0)}ms ` +
      `p99=${Math.round(overall['p(99)'] || 0)}ms max=${Math.round(overall.max || 0)}ms`,
  );
  return lines.join('\n') + '\n';
}

export function handleSummary(data) {
  const levels = String(__ENV.LEVELS).split(',').map(Number);
  const hold = Number(__ENV.HOLD);
  const text = report(data, levels, hold, __ENV.TAG || 'run');
  const out = { stdout: text };
  out[`/tmp/k6-${__ENV.TAG || 'run'}.json`] = JSON.stringify(data);
  return out;
}
