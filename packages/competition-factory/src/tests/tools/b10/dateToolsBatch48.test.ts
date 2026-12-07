import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { minutesDifference, zeroPad } from '@Tools/dateTime';
import * as tools from '@Assemblies/tools';

const { dateTime, plainDate, plainTime } = tools;

const ORIGINAL_TZ = process.env.TZ;

// formatting reads the runtime's zone; pin it so epoch instants land on a known day
beforeEach(() => {
  process.env.TZ = 'UTC';
});

afterEach(() => {
  // assigning undefined would store the string 'undefined'
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('weekdays with a Monday-first week', () => {
  it('gives a Sunday the week that contains it, Monday through that Sunday', () => {
    const sunday = new Date(2026, 11, 6); // Sunday 6 December 2026
    expect(plainDate.weekdays(sunday, 1)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  it('keeps the week for a Monday and for a Sunday-first week', () => {
    const monday = new Date(2026, 11, 7);
    expect(plainDate.weekdays(monday, 1)[0]).toEqual('2026-12-07');
    expect(plainDate.weekdays(monday, 1)[6]).toEqual('2026-12-13');
    const sunday = new Date(2026, 11, 6);
    expect(plainDate.weekdays(sunday)[0]).toEqual('2026-12-06');
    expect(plainDate.weekdays(sunday)[6]).toEqual('2026-12-12');
  });
});

describe('epoch zero and non-dates', () => {
  it('formats epoch zero as a date, as new Date(0) is', () => {
    expect(dateTime.formatDate(new Date(0))).toEqual('1970-01-01');
    expect(dateTime.formatDate(0)).toEqual('1970-01-01');
  });

  it('still formats an absent date as an empty string', () => {
    expect(dateTime.formatDate(null)).toEqual('');
    expect(dateTime.formatDate(undefined)).toEqual('');
    expect(dateTime.formatDate('')).toEqual('');
  });

  it('does not accept null as a date, while epoch zero is one', () => {
    expect(dateTime.isDate(null)).toEqual(false);
    expect(dateTime.isDate(0)).toEqual(true);
    expect(dateTime.isDate(new Date(0))).toEqual(true);
  });

  it('does not treat null or false as the same day as anything', () => {
    expect(plainDate.sameDay(null, null)).toEqual(false);
    expect(plainDate.sameDay(false, 0)).toEqual(false);
    expect(plainDate.sameDay(0, new Date(0))).toEqual(true);
  });
});

describe('minutesDifference', () => {
  it('is symmetric for timestamps thirty seconds apart', () => {
    const a = Date.UTC(2026, 11, 7, 10, 0, 0);
    const b = a + 30 * 1000;
    expect(minutesDifference(a, b)).toEqual(minutesDifference(b, a));
    expect(minutesDifference(a, b, false)).toEqual(-minutesDifference(b, a, false));
    expect(minutesDifference(a, a + 60 * 1000)).toEqual(1);
  });
});

describe('time splitting and padding', () => {
  it('refuses an out-of-range time', () => {
    expect(plainTime.splitTime('25:75')).toEqual({});
  });

  it('refuses minutes with trailing letters', () => {
    expect(plainTime.splitTime('10:30abc')).toEqual({});
  });

  it('refuses a trailing word', () => {
    expect(plainTime.splitTime('10:30 PM extra')).toEqual({});
  });

  it('still reads valid times', () => {
    expect(plainTime.splitTime('10:30')).toEqual({ hours: '10', minutes: '30', ampm: undefined });
    expect(plainTime.splitTime('2:05 pm')).toEqual({ hours: '2', minutes: '05', ampm: 'pm' });
    expect(plainTime.splitTime('00:00')).toEqual({ hours: '00', minutes: '00', ampm: undefined });
  });

  it('zeroPad always returns a string', () => {
    expect(zeroPad(14)).toBe('14');
    expect(zeroPad(4)).toBe('04');
    expect(zeroPad('09')).toBe('09');
  });
});
