// LOAD TEST (الفيديو: "تحت الحمل المتوقع") — expected production load for a
// single-VPS deployment: ramp to 50 concurrent diners and hold.
// (Sandbox shell cap is ~110s per run; durations are sized to fit.)
import { hitPublicPages, hitApi } from './lib.js';
export const options = {
  scenarios: {
    diners: { executor: 'ramping-vus', stages: [
      { duration: '20s', target: 50 }, { duration: '60s', target: 50 },
      { duration: '15s', target: 0 } ] },
  },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<800'] },
};
export default function () { hitPublicPages(); hitApi(); }
