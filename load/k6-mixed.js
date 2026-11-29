// MIXED: ~80% cached reads, ~10% product writes, ~10% logins (same user -> rate-limit aware).
import http from 'k6/http';
import { check } from 'k6';

const BASE = 'http://127.0.0.1:3001/api/v1';

export const options = {
  stages: [
    { duration: '10s', target: 15 },
    { duration: '50s', target: 15 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
  },
};

let n = 0;
export default function () {
  n++;
  const roll = (n % 10);
  if (roll === 0) {
    const res = http.post(`${BASE}/restaurants/${__ENV.RID}/categories/${__ENV.CAT}/products`,
      JSON.stringify({ name: `k6-mix-${Date.now()}-${n}`, basePrice: 9.99 }),
      { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${__ENV.TOKEN}` }, timeout: '15s' });
    check(res, { 'write 201': (r) => r.status === 201 });
  } else if (roll === 5) {
    const res = http.post(`${BASE}/auth/login`,
      JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASS }),
      { headers: { 'Content-Type': 'application/json' }, timeout: '15s' });
    check(res, { 'login 200/201/429': (r) => [200, 201, 429].includes(r.status) });
  } else {
    const res = http.get(`${BASE}/public/menus/${__ENV.SLUG}`, { timeout: '15s' });
    check(res, { 'read 200': (r) => r.status === 200 });
  }
}
