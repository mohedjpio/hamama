// STRESS TEST ("حدود التطبيق امتى يبدأ يفشل") — step the load up past the
// expected level until latency/error budgets break, to locate the ceiling.
import { hitPublicPages, hitApi } from './lib.js';
export const options = {
  scenarios: {
    stress: { executor: 'ramping-vus', stages: [
      { duration: '25s', target: 75 }, { duration: '30s', target: 150 },
      { duration: '30s', target: 250 }, { duration: '15s', target: 0 } ] },
  },
  thresholds: { http_req_failed: ['rate<0.10'] },
};
export default function () { hitPublicPages(); hitApi(); }
