// SPIKE TEST ("زيادة مفاجئة وكبيرة في عدد المستخدمين") — 10 -> 250 users
// almost instantly, hold, drop back, watch recovery.
import { hitPublicPages, hitApi } from './lib.js';
export const options = {
  scenarios: {
    spike: { executor: 'ramping-vus', stages: [
      { duration: '15s', target: 10 }, { duration: '5s', target: 250 },
      { duration: '30s', target: 250 }, { duration: '10s', target: 10 },
      { duration: '20s', target: 10 }, { duration: '5s', target: 0 } ] },
  },
  thresholds: { http_req_failed: ['rate<0.05'] },
};
export default function () { hitPublicPages(); hitApi(); }
