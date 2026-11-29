// COLD STRESS: every request is a cache miss (random slug) -> exercises the DB path.
// 404s are the EXPECTED response for unknown slugs; only 5xx/timeouts count as failures.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  stages: [
    { duration: '8s', target: 10 },
    { duration: '15s', target: 25 },
    { duration: '15s', target: 50 },
    { duration: '15s', target: 75 },
    { duration: '15s', target: 100 },
    { duration: '12s', target: 0 },
  ],
  thresholds: {},
};

export default function () {
  const slug = `no-such-${Math.floor(Math.random() * 1e9)}`;
  const res = http.get(`http://127.0.0.1:3001/api/v1/public/menus/${slug}`, {
    timeout: '15s',
    responseCallback: http.expectedStatuses(404),
  });
  check(res, { 'expected 404': (r) => r.status === 404 });
}
