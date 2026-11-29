// SPIKE: sudden jump, then back to baseline; measures recovery.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  stages: [
    { duration: '15s', target: 10 },  // baseline
    { duration: '5s',  target: 150 }, // spike up
    { duration: '30s', target: 150 }, // hold spike
    { duration: '5s',  target: 10 },  // spike down
    { duration: '40s', target: 10 },  // recovery window
    { duration: '5s',  target: 0 },
  ],
  thresholds: {},
};

export default function () {
  const res = http.get(`http://127.0.0.1:3001/api/v1/public/menus/${__ENV.SLUG}`, { timeout: '15s' });
  check(res, { 'status 200': (r) => r.status === 200 });
}
