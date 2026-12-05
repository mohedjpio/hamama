import { isOpenAt, isValidOpeningHours, nextOpening } from '../../src/common/opening-hours';
import type { OpeningHours } from '../../src/common/opening-hours';

describe('opening hours', () => {
  // Egypt reinstated DST in 2023, so June local time is UTC+3.
  // A fixed +3h offset: the hours are read at the number, not at a zone.
  const tz = 180;

  describe('isValidOpeningHours', () => {
    it('accepts null/undefined and well-formed maps', () => {
      expect(isValidOpeningHours(null)).toBe(true);
      expect(isValidOpeningHours(undefined)).toBe(true);
      expect(isValidOpeningHours({})).toBe(true);
      expect(isValidOpeningHours({ '0': [['10:00', '23:00']], '6': [['18:00', '02:00'], ['10:00', '14:00']] })).toBe(true);
    });
    it('rejects bad shapes', () => {
      expect(isValidOpeningHours('always')).toBe(false);
      expect(isValidOpeningHours([['10:00', '12:00']])).toBe(false);
      expect(isValidOpeningHours({ '7': [['10:00', '12:00']] })).toBe(false); // weekday out of range
      expect(isValidOpeningHours({ mon: [['10:00', '12:00']] })).toBe(false);
      expect(isValidOpeningHours({ '1': [['25:00', '26:00']] })).toBe(false);
      expect(isValidOpeningHours({ '1': [['10:60', '12:00']] })).toBe(false);
      expect(isValidOpeningHours({ '1': [['10:00', '10:00']] })).toBe(false); // equal open/close
      expect(isValidOpeningHours({ '1': [['10:00', '12:00'], ['13:00', '14:00'], ['15:00', '16:00'], ['17:00', '18:00']] })).toBe(false); // too many
    });
  });

  describe('isOpenAt', () => {
    it('null/undefined hours are always open', () => {
      expect(isOpenAt(null, new Date('2026-06-01T10:00:00Z'), tz)).toBe(true);
      expect(isOpenAt(undefined, new Date('2026-06-01T10:00:00Z'), tz)).toBe(true);
    });
    it('an empty map is always closed', () => {
      expect(isOpenAt({}, new Date('2026-06-01T10:00:00Z'), tz)).toBe(false);
    });
    it('same-day ranges use local time, not UTC', () => {
      // 2026-06-01 is a Monday ('1'); June local = UTC+3.
      const hours: OpeningHours = { '1': [['10:00', '23:00']] };
      expect(isOpenAt(hours, new Date('2026-06-01T07:00:00Z'), tz)).toBe(true); // 10:00 local, inclusive
      expect(isOpenAt(hours, new Date('2026-06-01T10:00:00Z'), tz)).toBe(true); // 13:00 local
      expect(isOpenAt(hours, new Date('2026-06-01T19:59:00Z'), tz)).toBe(true); // 22:59 local
      expect(isOpenAt(hours, new Date('2026-06-01T20:00:00Z'), tz)).toBe(false); // 23:00 local, exclusive
      expect(isOpenAt(hours, new Date('2026-06-01T04:00:00Z'), tz)).toBe(false); // 07:00 local
      // Same UTC instant on a different local weekday would be wrong: Sunday's hours do not apply Monday.
      expect(isOpenAt({ '0': [['00:00', '23:59']] }, new Date('2026-06-01T10:00:00Z'), tz)).toBe(false);
    });
    it('overnight ranges span midnight into the next day', () => {
      const hours: OpeningHours = { '1': [['22:00', '02:00']] }; // Monday night
      expect(isOpenAt(hours, new Date('2026-06-01T19:00:00Z'), tz)).toBe(true); // Mon 22:00 local
      expect(isOpenAt(hours, new Date('2026-06-01T22:30:00Z'), tz)).toBe(true); // Tue 01:30 local
      expect(isOpenAt(hours, new Date('2026-06-01T23:00:00Z'), tz)).toBe(false); // Tue 02:00 local, exclusive
      expect(isOpenAt(hours, new Date('2026-06-01T09:00:00Z'), tz)).toBe(false); // Mon 12:00 local
      // The overnight range does not leak into Monday's own early morning.
      expect(isOpenAt(hours, new Date('2026-05-31T22:30:00Z'), tz)).toBe(false); // Mon 01:30 local
    });
    it('weekend wrap: Sunday overnight covers early Monday', () => {
      const hours: OpeningHours = { '0': [['22:00', '02:00']] }; // Sunday night
      expect(isOpenAt(hours, new Date('2026-05-31T22:30:00Z'), tz)).toBe(true); // Mon 01:30 local
      expect(isOpenAt(hours, new Date('2026-05-31T19:30:00Z'), tz)).toBe(true); // Sun 22:30 local
    });
  });

  describe('nextOpening', () => {
    // 2026-06-01 is a Monday; June local = UTC+3 (Egypt DST).
    it('is null when hours are unset or the restaurant is open now', () => {
      expect(nextOpening(null, new Date('2026-06-01T06:00:00Z'), tz)).toBeNull();
      const hours: OpeningHours = { '1': [['10:00', '23:00']] };
      expect(nextOpening(hours, new Date('2026-06-01T10:00:00Z'), tz)).toBeNull(); // 13:00 local, inside
    });

    it('closed earlier the same day: opens today at the first range', () => {
      const hours: OpeningHours = { '1': [['10:00', '23:00']] };
      // 09:00 local
      expect(nextOpening(hours, new Date('2026-06-01T06:00:00Z'), tz)).toEqual({
        localDate: '2026-06-01', localTime: '10:00', today: '2026-06-01',
      });
    });

    it('an instant seconds before opening still resolves to that opening (offset math is exact)', () => {
      const hours: OpeningHours = { '1': [['10:00', '23:00']] };
      // 09:59:30 local; a one-hour offset slip would push the answer a week out
      expect(nextOpening(hours, new Date('2026-06-01T06:59:30Z'), tz)?.localDate).toBe('2026-06-01');
    });

    it('after the last range: tomorrow when the next day opens', () => {
      const hours: OpeningHours = { '1': [['10:00', '12:00']], '2': [['09:00', '22:00']] };
      // Monday 13:00 local
      expect(nextOpening(hours, new Date('2026-06-01T10:00:00Z'), tz)).toEqual({
        localDate: '2026-06-02', localTime: '09:00', today: '2026-06-01',
      });
    });

    it('after the last range with no other open day: same day next week', () => {
      const hours: OpeningHours = { '1': [['10:00', '12:00']] };
      // Monday 13:00 local
      expect(nextOpening(hours, new Date('2026-06-01T10:00:00Z'), tz)).toEqual({
        localDate: '2026-06-08', localTime: '10:00', today: '2026-06-01',
      });
    });

    it('overnight shift: closed at midday opens this evening, closed after the 02:00 tail waits a week', () => {
      const hours: OpeningHours = { '1': [['18:00', '02:00']] };
      // Monday 13:00 local -> opens tonight
      expect(nextOpening(hours, new Date('2026-06-01T10:00:00Z'), tz)).toEqual({
        localDate: '2026-06-01', localTime: '18:00', today: '2026-06-01',
      });
      // Tuesday 03:00 local: Monday's overnight range ended at 02:00, so next Monday 18:00
      expect(nextOpening(hours, new Date('2026-06-02T00:00:00Z'), tz)).toEqual({
        localDate: '2026-06-08', localTime: '18:00', today: '2026-06-02',
      });
    });

    it('split shift: closed in the gap opens at the second range today', () => {
      const hours: OpeningHours = { '1': [['10:00', '12:00'], ['17:00', '23:00']] };
      // Monday 13:30 local
      expect(nextOpening(hours, new Date('2026-06-01T10:30:00Z'), tz)).toEqual({
        localDate: '2026-06-01', localTime: '17:00', today: '2026-06-01',
      });
    });

    it('a week with no open days has no next opening', () => {
      expect(nextOpening({}, new Date('2026-06-01T06:00:00Z'), tz)).toBeNull();
    });

    it('winter time (no DST, UTC+2) still resolves local civil times', () => {
      // 2026-01-07 is a Wednesday; January local = UTC+2.
      const hours: OpeningHours = { '3': [['12:00', '22:00']] };
      // 10:00 local
      expect(nextOpening(hours, new Date('2026-01-07T08:00:00Z'), tz)).toEqual({
        localDate: '2026-01-07', localTime: '12:00', today: '2026-01-07',
      });
    });
  });
});
