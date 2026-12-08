import { asOfRequiredError, requiredAsOf } from './asOfDate';
/**
 * `plainDate` — a calendar day, with no time and no zone.
 *
 * The intent this module owns is "which day", answered without reference to a
 * clock or a location: `2026-09-09` is the same plainDate whether it is read in
 * Auckland or Los Angeles. Nothing here resolves an offset, and nothing here is
 * a point in time — a plainDate has no instant to be at.
 *
 * The wire format is an ISO date string (`YYYY-MM-DD`). Functions take and
 * return strings; `Date` appears only as internal arithmetic. That boundary is
 * deliberate: it is what lets the bodies below become `Temporal.PlainDate`
 * operations later without any caller changing.
 *
 * Siblings: `plainTime` (a wall clock with no day), and — for anything that
 * needs an offset or an absolute moment — `timeZone` / `zonedDateTime`.
 */

import { canonicalDate } from '@Tools/canonicalClock';
import { isDate } from '@Tools/dateTimeInternals';

// matches valid ISO date string
const re =
  /^([+-]?\d{4}(?!\d{2}\b))((-?)((0[1-9]|1[0-2])(\3([12]\d|0[1-9]|3[01]))?|W([0-4]\d|5[0-2])(-?[1-7])?|(00[1-9]|0[1-9]\d|[12]\d{2}|3([0-5]\d|6[1-6])))([T\s]((([01]\d|2[0-3])((:?)[0-5]\d)?|24:?00)([.,]\d+(?!:))?)?(\17[0-5]\d([.,]\d+)?)?([zZ]|([+-])([01]\d|2[0-3]):?([0-5]\d)?)?)?)?$/; //NOSONAR

export function isISODateString(dateString: unknown): boolean {
  if (typeof dateString !== 'string') return false;
  return re.test(dateString);
}

/** Whether a value is a real calendar date, `YYYY-MM-DD` or an ISO date-time's date (`canonicalClock.ts`). */
export function isValidDateString(scheduleDate: unknown): boolean {
  return canonicalDate(scheduleDate) !== undefined;
}

/**
 * The calendar day of a `YYYY-MM-DD` date or an ISO date-time, discarding any time and any zone designator; '' for
 * anything else: a day not on the calendar (`2026-02-30`), a date and time separated by a space, or another ISO shape
 * (`2026-W10`, `2026-061`, `20260302`, `2026-03`).
 */
export function extractDate(dateString: unknown): string {
  return canonicalDate(dateString) ?? '';
}

export function formatDate(date?: string | number | Date | null, separator = '-', format = 'YMD'): string {
  // only an absent value is empty: epoch 0 is an instant and formats like new Date(0)
  if (date == null || date === '') return '';
  if (typeof date === 'string' && !date.includes('T')) date = date + 'T00:00';

  const d = new Date(date);
  let month = '' + (d.getMonth() + 1);
  let day = '' + d.getDate();
  const year = d.getFullYear();

  if (month.length < 2) month = '0' + month;
  if (day.length < 2) day = '0' + day;

  if (format === 'DMY') return [day, month, year].join(separator);
  if (format === 'MDY') return [month, day, year].join(separator);
  if (format === 'YDM') return [year, day, month].join(separator);
  if (format === 'DYM') return [day, year, month].join(separator);
  if (format === 'MYD') return [month, year, day].join(separator);
  return [year, month, day].join(separator);
}

function isValidDateRange(minDate: Date, maxDate: Date) {
  return minDate <= maxDate;
}

/** Every calendar day from `startDt` to `endDt` inclusive, capped at 300 days. */
export function generateDateRange(startDt?: unknown, endDt?: unknown): string[] {
  if (!isValidDateString(startDt) || !isValidDateString(endDt)) return [];

  const startDateString = extractDate(startDt) + 'T00:00';
  const endDateString = extractDate(endDt) + 'T00:00';
  const startDate = new Date(startDateString);
  const endDate = new Date(endDateString);
  const process = isDate(endDate) && isDate(startDate) && isValidDateRange(startDate, endDate);
  const between: Date[] = [];
  let iterations = 0;

  if (process) {
    const currentDate = startDate;
    let dateSecs = currentDate.getTime();
    while (dateSecs <= endDate.getTime() && iterations < 300) {
      iterations += 1;
      // must be a *new* Date otherwise it is an array of the same object
      between.push(new Date(currentDate));
      dateSecs = currentDate.setDate(currentDate.getDate() + 1);
    }
  }

  return between.map((date) => formatDate(date));
}

export function addDays(date: string, days = 7): string {
  const universalDate = extractDate(date) + 'T00:00';
  const now = new Date(universalDate);
  const adjustedDate = new Date(now.setDate(now.getDate() + days));
  return formatDate(adjustedDate);
}

export function addWeek(date: string): string {
  return addDays(date);
}

export function subtractWeek(date: string, dateFormat?: string): string {
  const universalDate = extractDate(date) + 'T00:00';
  const now = new Date(universalDate);
  // NOTE: `dateFormat` arrives in formatDate's `separator` position. Preserved
  // verbatim from the pre-split implementation — changing it here would be a
  // silent behaviour change, not a refactor.
  return formatDate(now.setDate(now.getDate() - 7), dateFormat);
}

export function getDateByWeek(week: number, year: number, dateFormat?: string, sunday = false): string {
  const date = new Date(year, 0, 1 + (week - 1) * 7);
  const startValue = sunday ? 0 : 1;
  date.setDate(date.getDate() + (startValue - date.getDay()));
  // NOTE: `dateFormat` in the `separator` position — see subtractWeek.
  return formatDate(date, dateFormat);
}

export function dateFromDay(year: number, day: number, dateFormat?: string): string {
  const date = new Date(year, 0); // initialize a date in `year-01-01`
  // NOTE: `dateFormat` in the `separator` position — see subtractWeek.
  return formatDate(new Date(date.setDate(day)), dateFormat); // add the number of days
}

export function dateStringDaysChange(dateString: string, daysChange: number): string {
  const date = new Date(dateString);
  date.setUTCDate(date.getUTCDate() + daysChange);
  return extractDate(date.toISOString());
}

/**
 * The seven dates of the week containing `date` (the asOf instant). Required: a missing date, or one that is not a `Date`
 * or epoch milliseconds, throws a `RangeError`.
 */
export function weekdays(date: Date | number, firstDayOfWeek = 0): string[] {
  if (!isDate(date)) throw asOfRequiredError('weekdays', 'date');
  requiredAsOf('weekdays', date, 'date');
  const dates = [0, 1, 2, 3, 4, 5, 6].map((i) => dayOfWeek(date, i + firstDayOfWeek));
  return dates;

  function dayOfWeek(date: Date | number, index: number) {
    const d = new Date(date);
    const day = d.getDay();
    // days since the week's first day, so a day before `firstDayOfWeek` in the Sunday-based numbering
    // (a Sunday in a Monday-first week) stays in the week that contains it
    const sinceWeekStart = (((day - firstDayOfWeek) % 7) + 7) % 7;
    const diff = index - firstDayOfWeek - sinceWeekStart;

    const nextDate = new Date(d.setDate(d.getDate() + diff));
    return formatDate(nextDate);
  }
}

/**
 * Whether two values are on the same calendar day (scheduling-pipeline.md § 3.8 rule 7). A date or date-time string is
 * read as written, its time and any zone designator discarded, so no runtime zone enters: `2026-03-02` and
 * `2026-03-02T20:00-05:00` are the same day everywhere. A string that is not a date is the same day as nothing. Two
 * `Date` objects are compared in the runtime's zone, as before.
 */
export function sameDay(date1: unknown, date2: unknown): boolean;
// eslint-disable-next-line no-redeclare -- overload implementation
export function sameDay(date1: unknown, date2: unknown) {
  if (typeof date1 === 'string' || typeof date2 === 'string') {
    const day = canonicalDate(date1);
    return day !== undefined && day === canonicalDate(date2);
  }
  // a value that is not a date (null, a boolean) is the same day as nothing, rather than epoch 0
  if (!isDate(date1) || !isDate(date2)) return false;
  // isDate: each is a Date, or a value that reads as a number and is given to Date as it stands
  const d1 = new Date(date1 as Date | number);
  const d2 = new Date(date2 as Date | number);
  return d1.getFullYear() === d2.getFullYear() && d1.getMonth() === d2.getMonth() && d1.getDate() === d2.getDate();
}

/** Whether `dateString` is strictly before `asOf`. `asOf` is required: missing or unreadable throws a `RangeError`. */
export function isDateInPast(dateString: string, asOf: Date | string): boolean {
  return new Date(dateString) < requiredAsOf('isDateInPast', asOf);
}

export function localizeDate(
  submittedDate: string | number | Date,
  dateLocalization?: Intl.DateTimeFormatOptions,
  locale?: Intl.LocalesArgument,
): string | undefined;
// eslint-disable-next-line no-redeclare -- overload implementation
export function localizeDate(
  submittedDate: string | number | Date,
  dateLocalization?: Intl.DateTimeFormatOptions,
  locale?: Intl.LocalesArgument,
): string | undefined {
  const date = new Date(submittedDate);
  if (!isDate(date)) return undefined;
  const defaultLocalization: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  };
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- retain the default for falsy localization options
  return date.toLocaleDateString(locale, dateLocalization || defaultLocalization);
}

export const plainDate = {
  dateStringDaysChange,
  generateDateRange,
  isValidDateString,
  isISODateString,
  getDateByWeek,
  isDateInPast,
  localizeDate,
  dateFromDay,
  subtractWeek,
  extractDate,
  formatDate,
  weekdays,
  addWeek,
  sameDay,
  addDays,
};
