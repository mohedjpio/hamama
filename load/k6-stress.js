// STRESS: ramp past capacity to find the breaking point.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  stages: [
    { duration: '8s', target: 10 },
    { duration: '15s', target: 25 },
    { duration: '15s', target: 50 },
    { duration: '15s', target: 100 },
    { duration: '15s', target: 150 },
    { duration: '15s', target: 200 },
    { duration: '12s', target: 0 },
  ],
  thresholds: {},
};

export default function () {
  const res = http.get(`http://127.0.0.1:3001/api/v1/public/menus/${__ENV.SLUG}`, { timeout: '15s' });
  check(res, { 'status 200': (r) => r.status === 200 });
}
