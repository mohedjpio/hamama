/**
 * Opening hours per restaurant, stored as JSON on RestaurantSetting:
 *   { "0": [["10:00","23:00"]], "6": [["18:00","02:00"]] }
 * Keys are JS weekdays ("0" = Sunday .. "6" = Saturday); values are up to 3
 * [open, close] ranges in HH:MM 24h, interpreted in the restaurant's IANA
 * timezone. A range whose close is earlier than its open spans midnight.
 * Null/unset hours mean always open (the behavior before this existed).
 */
export type OpeningRange = [string, string];
export type OpeningHours = Record<string, OpeningRange[]>;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_RANGES_PER_DAY = 3;

export function isValidOpeningHours(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  for (const [day, ranges] of Object.entries(value)) {
    if (!/^[0-6]$/.test(day)) return false;
    if (!Array.isArray(ranges) || ranges.length > MAX_RANGES_PER_DAY) return false;
    for (const range of ranges) {
      if (!Array.isArray(range) || range.length !== 2) return false;
      const [open, close] = range;
      if (typeof open !== 'string' || typeof close !== 'string') return false;
      if (!TIME_RE.test(open) || !TIME_RE.test(close) || open === close) return false;
    }
  }
  return true;
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function localParts(instant: Date, tz: string): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const localMidnightUtc = Date.parse(`${get('year')}-${get('month')}-${get('day')}T00:00:00Z`);
  return { weekday: new Date(localMidnightUtc).getUTCDay(), minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** Whether the restaurant is open at `instant`. Unset hours = always open. */
export function isOpenAt(hours: OpeningHours | null | undefined, instant: Date, tz: string): boolean {
  if (!hours) return true;
  const { weekday, minutes } = localParts(instant, tz);
  const today = hours[String(weekday)] ?? [];
  const yesterday = hours[String((weekday + 6) % 7)] ?? [];
  // Today's ranges count from their opening time onward; an overnight range
  // only covers after-midnight times on the FOLLOWING day, so the pre-noon
  // part comes from yesterday's overnight ranges.
  const openToday = today.some(([o, c]) => {
    const om = toMin(o);
    const cm = toMin(c);
    return cm > om ? minutes >= om && minutes < cm : minutes >= om;
  });
  const openFromYesterday = yesterday.some(([o, c]) => toMin(c) <= toMin(o) && minutes < toMin(c));
  return openToday || openFromYesterday;
}
