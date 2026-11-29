// SOAK: sustained moderate load; memory growth checked via external RSS sampler.
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  stages: [
    { duration: '8s', target: 20 },
    { duration: '45s', target: 20 },
    { duration: '7s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  const res = http.get(`http://127.0.0.1:3001/api/v1/public/menus/${__ENV.SLUG}`, { timeout: '15s' });
  check(res, { 'status 200': (r) => r.status === 200 });
}
