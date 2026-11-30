// Baseline: cached public menu read (GET /public/menus/:slug).
// One iteration = one page view of the public menu.
import http from 'k6/http';
import { Counter } from 'k6/metrics';
import { buildOptions, handleSummary } from './lib.js';

const BASE = __ENV.BASE || 'http://127.0.0.1:3001/api/v1';
const SLUG = __ENV.SLUG;
const LEVELS = String(__ENV.LEVELS || '2,4,8,16,32,64').split(',').map(Number);
const HOLD = Number(__ENV.HOLD || 10);

const httpStatus = new Counter('http_status');
const statusClass = new Counter('status_class');

export const options = { ...buildOptions(LEVELS, HOLD), discardResponseBodies: true };
export { handleSummary };

export default function () {
  const res = http.get(`${BASE}/public/menus/${SLUG}`, {
    tags: { name: 'public-menu' },
    timeout: '30s',
  });
  httpStatus.add(1, { code: String(res.status) });
  statusClass.add(1, { class: `${Math.floor(res.status / 100)}xx` });
}
