// Shared helpers for the Menu SaaS k6 suites (video: JMeter/k6/Locust batch).
import http from 'k6/http';
import { check } from 'k6';

export const WEB = __ENV.WEB_URL || 'http://localhost:3100';
export const API = __ENV.API_URL || 'http://localhost:3001/api/v1';

export function hitPublicPages() {
  const home = http.get(`${WEB}/`);
  check(home, { 'home 200': (r) => r.status === 200 });
  const menu = http.get(`${WEB}/m/mtam-alnyl`);
  check(menu, { 'menu 200': (r) => r.status === 200, 'menu has restaurant': (r) => r.body.includes('مطعم') });
  return { home, menu };
}

export function hitApi() {
  const pub = http.get(`${API}/public/menus/mtam-alnyl`);
  check(pub, { 'api public menu 200': (r) => r.status === 200, 'api menu json': (r) => (r.body || '').length > 100 });
  return pub;
}
