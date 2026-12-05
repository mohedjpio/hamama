import { gmtLabel, offsetMinutesOf, suggestTimezone } from '../../src/common/geo';

/**
 * A dropped pin suggests a timezone offset. The lookup is offline and the
 * offset is read at the moment asked, so the same pin answers +2 in winter and
 * +3 in summer in Cairo: the suggestion follows the zone, which is the whole
 * reason the suggestion exists rather than a hardcoded number.
 */
describe('pin -> timezone suggestion', () => {
  const CAIRO = [30.0444, 31.2357] as const;
  const RIYADH = [24.7136, 46.6753] as const;
  const LONDON = [51.5074, -0.1278] as const;
  const JAN = new Date('2026-01-15T12:00:00Z');
  const JUL = new Date('2026-07-15T12:00:00Z');

  it('finds the zone for a coordinate and the offset that zone is at right now', () => {
    expect(suggestTimezone(CAIRO[0], CAIRO[1], JAN)).toEqual({
      zone: 'Africa/Cairo', offsetMinutes: 120, gmtLabel: 'GMT+2',
    });
    // The same pin in July: Egypt is on summer time, so the suggestion is +3.
    expect(suggestTimezone(CAIRO[0], CAIRO[1], JUL)).toEqual({
      zone: 'Africa/Cairo', offsetMinutes: 180, gmtLabel: 'GMT+3',
    });
  });

  it('a zone without DST answers the same offset all year', () => {
    expect(suggestTimezone(RIYADH[0], RIYADH[1], JAN)).toEqual({ zone: 'Asia/Riyadh', offsetMinutes: 180, gmtLabel: 'GMT+3' });
    expect(suggestTimezone(RIYADH[0], RIYADH[1], JUL)).toEqual({ zone: 'Asia/Riyadh', offsetMinutes: 180, gmtLabel: 'GMT+3' });
  });

  it('handles a zero offset and a half-hour offset in the label', () => {
    expect(suggestTimezone(LONDON[0], LONDON[1], JAN)).toEqual({ zone: 'Europe/London', offsetMinutes: 0, gmtLabel: 'GMT' });
    expect(suggestTimezone(LONDON[0], LONDON[1], JUL)).toEqual({ zone: 'Europe/London', offsetMinutes: 60, gmtLabel: 'GMT+1' });
    expect(gmtLabel(-210)).toBe('GMT-3:30');
    expect(gmtLabel(330)).toBe('GMT+5:30');
    expect(offsetMinutesOf('UTC', JAN)).toBe(0);
  });
});
