import { offsetMinutesAt } from '@Tools/zonedDateTime';
import { describe, expect, it, vi } from 'vitest';

/**
 * `offsetMinutesAt` remembers a zone's offset for a whole UTC hour when the hour's first and last millisecond agree.
 * The oracle here is an independent formatter: for every zone, every transition in a year is found to the minute,
 * and the memo is asked about the transition's hour starting from its first instant (which fills the memo) before the
 * instants around the transition. A memo that trusted the first instant of an hour would answer the minutes after a
 * mid-hour transition (a half-hour zone's, such as America/St_Johns or Australia/Lord_Howe) with the old offset.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const oracles = new Map<string, Intl.DateTimeFormat>();
function oracle(ms: number, timeZone: string): number {
  let formatter = oracles.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZone,
    });
    oracles.set(timeZone, formatter);
  }
  const parts: Record<string, number> = {};
  for (const { type, value } of formatter.formatToParts(new Date(ms))) {
    if (type !== 'literal') parts[type] = Number(value);
  }
  const asIfUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const minutes = Math.round((asIfUtc - ms) / MINUTE);
  return minutes === 0 ? 0 : minutes;
}

/** The first minute at which the oracle's offset differs from `from`'s, between `from` and `to`. */
function transitionMinute(timeZone: string, from: number, to: number): number {
  const before = oracle(from, timeZone);
  let low = from;
  let high = to;
  while (high - low > MINUTE) {
    const middle = low + Math.floor((high - low) / 2 / MINUTE) * MINUTE;
    if (oracle(middle, timeZone) === before) low = middle;
    else high = middle;
  }
  return high;
}

function transitionsIn(timeZone: string, year: number): number[] {
  const transitions: number[] = [];
  const end = Date.UTC(year + 1, 0, 1);
  for (let day = Date.UTC(year, 0, 1); day < end; day += DAY) {
    if (oracle(day, timeZone) !== oracle(day + DAY, timeZone))
      transitions.push(transitionMinute(timeZone, day, day + DAY));
  }
  return transitions;
}

const zones = Intl.supportedValuesOf('timeZone');

describe('offsetMinutesAt remembers whole hours, exactly', () => {
  it('agrees with an independent formatter around every 2026 transition in every zone', () => {
    let transitions = 0;
    let midHour = 0;
    const wrong: string[] = [];
    for (const timeZone of zones) {
      for (const transition of transitionsIn(timeZone, 2026)) {
        transitions += 1;
        const hourStart = Math.floor(transition / HOUR) * HOUR;
        if (hourStart !== transition) midHour += 1;
        // the hour's first instant first: the one a memo of the first instant asked would keep
        const instants = [hourStart, transition - MINUTE, transition, transition + MINUTE, hourStart + HOUR - 1];
        for (const ms of instants) {
          const expected = oracle(ms, timeZone);
          const actual = offsetMinutesAt(ms, timeZone);
          if (actual !== expected) wrong.push(`${timeZone} ${new Date(ms).toISOString()}: ${actual} != ${expected}`);
        }
      }
    }
    expect(wrong).toEqual([]);
    // the test looked at something: zones with daylight time, and some whose change is not on the UTC hour
    expect(transitions).toBeGreaterThan(100);
    expect(midHour).toBeGreaterThan(0);
  });

  it('agrees at instants spread through the year in a sample of zones, asked twice', () => {
    const sample = [
      'UTC',
      'America/New_York',
      'America/St_Johns',
      'Europe/London',
      'Asia/Kolkata',
      'Australia/Lord_Howe',
    ];
    for (const timeZone of sample) {
      for (let ms = Date.UTC(2026, 0, 1, 0, 7); ms < Date.UTC(2027, 0, 1); ms += 7 * HOUR + 13 * MINUTE) {
        expect(offsetMinutesAt(ms, timeZone)).toBe(oracle(ms, timeZone));
        expect(offsetMinutesAt(ms, timeZone)).toBe(oracle(ms, timeZone));
      }
    }
  });

  it('formats each zone hour once: a day of instants costs a handful of Intl calls, not one or two each', () => {
    const formatToParts = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    try {
      // a day's matches in one venue zone: 1,000 instants between 09:00 and 21:59 local (13 hours), in a zone and on
      // a date the memo has not seen
      const base = Date.UTC(2026, 6, 14, 13);
      for (let i = 0; i < 1000; i += 1) offsetMinutesAt(base + ((i * 7919) % (13 * HOUR)), 'America/Chicago');
      const calls = formatToParts.mock.calls.length;
      // two per hour (its first and last millisecond), 13 hours
      expect(calls).toBeLessThanOrEqual(26);
      expect(calls).toBeGreaterThan(0);
    } finally {
      formatToParts.mockRestore();
    }
  });

  it('refuses what it refused before: no zone, an unknown zone, an instant that is not finite', () => {
    expect(offsetMinutesAt(Date.UTC(2026, 5, 1))).toBeUndefined();
    expect(offsetMinutesAt(Date.UTC(2026, 5, 1), 'Not/AZone')).toBeUndefined();
    expect(offsetMinutesAt(Number.NaN, 'Europe/London')).toBeUndefined();
    expect(Object.is(offsetMinutesAt(Date.UTC(2026, 0, 15, 12), 'UTC'), 0)).toBe(true);
  });
});
