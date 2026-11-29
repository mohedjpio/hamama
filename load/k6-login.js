// LOGIN BURST: unique emails bypass the per-email rate limit; measures bcrypt cost on CPU.
import http from 'k6/http';
import { check } from 'k6';

const BASE = 'http://127.0.0.1:3001/api/v1';

export const options = {
  vus: 5,
  duration: '45s',
  thresholds: {},
};

export default function () {
  // register fresh user then login, unique email each iteration -> real bcrypt work, no cache
  const email = `k6-login-${Date.now()}-${Math.floor(Math.random()*1e9)}@load.test`;
  const reg = http.post(`${BASE}/auth/register`,
    JSON.stringify({ email, password: 'K6LoadTest1!', name: 'K6' }),
    { headers: { 'Content-Type': 'application/json' }, timeout: '20s' });
  check(reg, { 'register 201': (r) => r.status === 201 });
  const res = http.post(`${BASE}/auth/login`,
    JSON.stringify({ email, password: 'K6LoadTest1!' }),
    { headers: { 'Content-Type': 'application/json' }, timeout: '20s' });
  check(res, { 'login ok': (r) => [200, 201].includes(r.status) });
}
