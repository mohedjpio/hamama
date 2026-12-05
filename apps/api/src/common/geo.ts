import tzLookup from 'tz-lookup';

/**
 * Turning a dropped pin into a timezone suggestion.
 *
 * The lookup is offline: tz-lookup bundles the boundary data, so a coordinate
 * never leaves the server and there is no key and no API call. What comes back
 * is a suggestion to prefill the owner's offset picker, nothing more: the
 * restaurant stores an integer offset that the owner sets, and a manual value
 * is never overwritten by a later suggestion.
 */
export interface TimezoneSuggestion {
  /** The IANA zone the coordinate falls in, e.g. "Africa/Cairo". */
  zone: string;
  /** The offset that zone is at right now, in minutes east of UTC (120 for +2). */
  offsetMinutes: number;
  /** What the screen shows beside the picker, e.g. "GMT+2". */
  gmtLabel: string;
}

/** Offset of a zone at one instant, in minutes east of UTC. */
export function offsetMinutesOf(zone: string, at: Date = new Date()): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value;
  // "GMT+02:00" / "GMT-03:30" / "GMT" (which is plain UTC)
  const m = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name ?? '');
  if (!m) return 0;
  const sign = m[1] === '-' ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3]));
}

/** "GMT+2", "GMT-3:30", "GMT" for an offset in minutes. */
export function gmtLabel(offsetMinutes: number): string {
  if (offsetMinutes === 0) return 'GMT';
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `GMT${sign}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

/** The zone a coordinate falls in and the offset it is at right now. */
export function suggestTimezone(latitude: number, longitude: number, at: Date = new Date()): TimezoneSuggestion {
  const zone = tzLookup(latitude, longitude);
  const offsetMinutes = offsetMinutesOf(zone, at);
  return { zone, offsetMinutes, gmtLabel: gmtLabel(offsetMinutes) };
}
