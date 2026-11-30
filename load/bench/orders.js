// Baseline: public order create (POST /public/menus/:slug/orders).
// Each iteration is a distinct customer: a unique X-Forwarded-For per
// iteration so the per-IP flood guard (5 orders / 10 min / IP) does not cap
// throughput, and a unique phone so the 3-active-orders-per-phone cap does not
// either. The API runs with TRUST_PROXY=1, like behind a load balancer.
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';
import { buildOptions, handleSummary } from './lib.js';

const BASE = __ENV.BASE || 'http://127.0.0.1:3001/api/v1';
const SLUG = __ENV.SLUG;
const PRODUCT = __ENV.PRODUCT;
const LEVELS = String(__ENV.LEVELS || '1,2,4,8,16').split(',').map(Number);
const HOLD = Number(__ENV.HOLD || 10);
// Per-run offset so a rerun never reuses an IP or phone from an earlier run.
const RUN_BASE = Number(__ENV.RUN_BASE || 0);

const httpStatus = new Counter('http_status');
const statusClass = new Counter('status_class');

export const options = { ...buildOptions(LEVELS, HOLD), discardResponseBodies: true };
export { handleSummary };

export default function () {
  // Unique per (VU, iteration, run): no repeated identity across levels or
  // across reruns, so the per-IP and per-phone caps never fire by accident.
  const i = RUN_BASE + exec.vu.idInInstance * 1000000 + exec.vu.iterationInInstance;
  const ip = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${(i & 255) || 1}`;
  const body = JSON.stringify({
    type: 'PICKUP',
    customerName: `Load Customer ${i}`,
    customerPhone: `010${String(10000000 + (i % 89999999))}`,
    items: [{ productId: PRODUCT, quantity: 1 }],
  });
  const res = http.post(`${BASE}/public/menus/${SLUG}/orders`, body, {
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    tags: { name: 'public-order-create' },
    timeout: '30s',
  });
  httpStatus.add(1, { code: String(res.status) });
  statusClass.add(1, { class: `${Math.floor(res.status / 100)}xx` });
}
