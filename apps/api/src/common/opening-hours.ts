/**
 * Opening hours per restaurant, stored as JSON on RestaurantSetting:
 *   { "0": [["10:00","23:00"]], "6": [["18:00","02:00"]] }
 * Keys are JS weekdays ("0" = Sunday .. "6" = Saturday); values are up to 3
 * [open, close] ranges in HH:MM 24h, read at the restaurant's stored offset
 * (minutes east of UTC). A range whose close is earlier than its open spans
 * midnight.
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

/** Local date and clock time of an instant at a fixed offset: shift, read UTC. */
function localParts(instant: Date, offsetMinutes: number): { weekday: number; minutes: number; date: string } {
  const shifted = new Date(instant.getTime() + offsetMinutes * 60_000);
  const date = shifted.toISOString().slice(0, 10);
  return { weekday: shifted.getUTCDay(), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(), date };
}

/** Civil local date+time at a fixed offset -> UTC instant. No iteration: a
 *  fixed offset has no gaps. */
function localToUtc(date: string, time: string, offsetMinutes: number): Date {
  return new Date(Date.parse(`${date}T${time}:00Z`) - offsetMinutes * 60_000);
}

/** Whether the restaurant is open at `instant`. Unset hours = always open. */
export function isOpenAt(hours: OpeningHours | null | undefined, instant: Date, offsetMinutes: number): boolean {
  if (!hours) return true;
  const { weekday, minutes } = localParts(instant, offsetMinutes);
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

export interface NextOpening {
  /** Restaurant-local civil date/time of the next opening, for display. */
  localDate: string; // YYYY-MM-DD
  localTime: string; // HH:MM
  /** Restaurant-local civil date of `instant`, so the client can say today/tomorrow/weekday. */
  today: string;
}

/**
 * The next moment the restaurant opens after `instant`, as restaurant-local
 * civil time. Returns null when the restaurant is open now, when hours are
 * unset (always open), or when no day in the coming week opens at all.
 * Overnight and split shifts fall out of the day scan naturally.
 */
export function nextOpening(hours: OpeningHours | null | undefined, instant: Date, offsetMinutes: number): NextOpening | null {
  if (!hours) return null;
  if (isOpenAt(hours, instant, offsetMinutes)) return null;
  const { date: today } = localParts(instant, offsetMinutes);
  let best: { at: number; localDate: string; localTime: string } | null = null;
  for (let add = 0; add <= 7; add++) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) + add * 86_400_000).toISOString().slice(0, 10);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    for (const [open] of hours[String(weekday)] ?? []) {
      const at = localToUtc(date, open, offsetMinutes).getTime();
      if (at <= instant.getTime()) continue;
      if (!best || at < best.at) best = { at, localDate: date, localTime: open };
    }
  }
  return best ? { localDate: best.localDate, localTime: best.localTime, today } : null;
}
