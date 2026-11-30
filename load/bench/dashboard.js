// Baseline: owner dashboard page load. One iteration = one owner opening
// the restaurant overview page, which fires 4 authenticated API calls:
// restaurant, analytics/orders, analytics/overview, orders?limit=50.
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { buildOptions, handleSummary } from './lib.js';

const BASE = __ENV.BASE || 'http://127.0.0.1:3001/api/v1';
const RID = __ENV.RID;
const TOKEN = __ENV.TOKEN;
const LEVELS = String(__ENV.LEVELS || '1,2,4,8,16').split(',').map(Number);
const HOLD = Number(__ENV.HOLD || 10);

const httpStatus = new Counter('http_status');
const statusClass = new Counter('status_class');

export const options = { ...buildOptions(LEVELS, HOLD), discardResponseBodies: true };
export { handleSummary };

const H = () => ({ headers: { Authorization: `Bearer ${TOKEN}` }, timeout: '30s' });

function hit(path, name) {
  const res = http.get(`${BASE}${path}`, { ...H(), tags: { name } });
  httpStatus.add(1, { code: String(res.status) });
  statusClass.add(1, { class: `${Math.floor(res.status / 100)}xx` });
}

export default function () {
  hit(`/restaurants/${RID}`, 'dashboard-restaurant');
  hit(`/restaurants/${RID}/analytics/orders?days=30`, 'dashboard-analytics-orders');
  hit(`/restaurants/${RID}/analytics/overview?days=30`, 'dashboard-analytics-overview');
  hit(`/restaurants/${RID}/orders?limit=50`, 'dashboard-orders');
}
