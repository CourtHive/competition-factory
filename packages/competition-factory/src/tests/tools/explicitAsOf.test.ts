import { setClock, setCompetitionClock } from '@Tools/clock';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as tools from '@Assemblies/tools';

/**
 * The 8.0.0 `asOf` contract for the nine date helpers: no implicit "now". A missing or unreadable instant throws a
 * RangeError naming the helper, and an explicit one is used without reading the clock.
 */

const ISO = '2026-11-24T21:00:00.000Z';
const AS_OF = new Date(ISO);
const MISSING = [undefined, null, ''];
const UNREADABLE = [new Date(Number.NaN), 'not-a-date', Number.NaN];

const { dateTime, plainDate, timeZone } = tools;

// each helper called with `asOf` substituted; the name is the one its RangeError must carry
const dateHelpers: [string, (asOf: any) => unknown][] = [
  ['getUTCdateString', (asOf) => dateTime.getUTCdateString(asOf)],
  ['timeUTC', (asOf) => dateTime.timeUTC(asOf)],
  ['offsetDate', (asOf) => dateTime.offsetDate(asOf)],
  ['offsetTime', (asOf) => dateTime.offsetTime(asOf)],
  ['timeToDate', (asOf) => dateTime.timeToDate('09:30', asOf)],
  ['weekdays', (asOf) => plainDate.weekdays(asOf)],
  ['isDateInPast', (asOf) => plainDate.isDateInPast('2026-01-01', asOf)],
  ['generateTimeCode', (asOf) => tools.generateTimeCode(0, asOf)],
  ['getTimeZoneOffsetMinutes', (asOf) => timeZone.getTimeZoneOffsetMinutes('America/New_York', asOf)],
];

function failingClock() {
  const source = vi.fn((): string => {
    throw new Error('the clock was read');
  });
  setClock(source);
  setCompetitionClock({ nowMs: source as any });
  return source;
}

afterEach(() => {
  setCompetitionClock();
  setClock();
});

describe('the nine date helpers require asOf', () => {
  it.each(dateHelpers)('%s throws a RangeError naming itself when asOf is missing', (name, call) => {
    const source = failingClock();
    for (const missing of MISSING) {
      expect(() => call(missing)).toThrow(RangeError);
      expect(() => call(missing)).toThrow(`${name}: asOf is required`);
    }
    expect(source).not.toHaveBeenCalled();
  });

  it.each(dateHelpers)('%s throws a RangeError when asOf is unreadable', (name, call) => {
    const source = failingClock();
    for (const unreadable of UNREADABLE) {
      expect(() => call(unreadable)).toThrow(RangeError);
      expect(() => call(unreadable)).toThrow(`${name}: asOf is required`);
    }
    expect(source).not.toHaveBeenCalled();
  });

  it('answers from an explicit asOf without reading the clock or changing the supplied Date', () => {
    const source = failingClock();
    const local = new Date(ISO);
    const localMidnightUTC = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());

    expect(dateTime.getUTCdateString(AS_OF)).toEqual('2026-11-24');
    expect(dateTime.getUTCdateString(ISO)).toEqual('2026-11-24');
    expect(dateTime.timeUTC(AS_OF)).toEqual(localMidnightUTC);
    expect(dateTime.offsetDate(AS_OF).getTime()).toEqual(AS_OF.getTime() - AS_OF.getTimezoneOffset() * 60000);
    expect(dateTime.offsetTime(ISO)).toEqual(dateTime.offsetDate(AS_OF).getTime());
    // 0 - offset, not offset * -1: in UTC the product is -0, which toEqual tells apart from 0
    expect(dateTime.offsetTime(0)).toEqual(0 - new Date(0).getTimezoneOffset() * 60000);
    expect(dateTime.timeToDate('09:30', AS_OF).getTime()).toEqual(
      dateTime.offsetDate(dateTime.offsetDate(AS_OF).setHours(9, 30, 0, 0)).getTime(),
    );
    expect(plainDate.weekdays(AS_OF, 1)).toHaveLength(7);
    expect(plainDate.weekdays(AS_OF.getTime())).toEqual(plainDate.weekdays(AS_OF));
    expect(plainDate.isDateInPast(ISO, AS_OF)).toEqual(false);
    expect(plainDate.isDateInPast('2026-11-24T20:59:59.999Z', ISO)).toEqual(true);
    const code = tools.generateTimeCode(-1, AS_OF);
    expect(code).toMatch(/^[0-9A-Z]{6}$/);
    expect(tools.generateTimeCode(-1, ISO)).toEqual(code);
    expect(timeZone.getTimeZoneOffsetMinutes('America/New_York', AS_OF)).toEqual(-300);
    expect(timeZone.getTimeZoneOffsetMinutes('Not/AZone', AS_OF)).toBeUndefined();

    expect(AS_OF.toISOString()).toEqual(ISO);
    expect(source).not.toHaveBeenCalled();
  });
});
