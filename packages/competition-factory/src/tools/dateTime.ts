/**
 * Legacy date/time surface — kept intact so no caller has to move.
 *
 * The calendar intents this file used to conflate now live in dedicated modules:
 * `@Tools/plainDate` (a calendar day), `@Tools/plainTime` (a wall clock), and
 * `@Tools/timeZone` / `@Tools/zonedDateTime` (an offset-resolved moment). Those are
 * the modules to reach for in new code — they say which intent is meant, which
 * this file's flat namespace never could.
 *
 * Everything below is either re-exported from those modules or is a helper that
 * still mixes intents (an instant, or a wall clock resolved against one). Names,
 * signatures and behaviour are unchanged.
 */

import { dateValidation, timeValidation, validDateString } from '@Tools/dateTimePatterns';
import { isDateObject, zeroPad, isDate } from '@Tools/dateTimeInternals';
import { asOfRequiredError, requiredAsOf } from '@Tools/asOfDate';
import {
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
} from '@Tools/plainDate';
import {
  dayMinutesToTimeString,
  timeStringMinutes,
  validTimeValue,
  militaryTime,
  isTimeString,
  regularTime,
  convertTime,
  extractTime,
  splitTime,
  timeSort,
  tidyTime,
  HHMMSS,
} from '@Tools/plainTime';

export {
  dayMinutesToTimeString,
  dateStringDaysChange,
  isValidDateString,
  generateDateRange,
  timeStringMinutes,
  isISODateString,
  getDateByWeek,
  validTimeValue,
  isDateInPast,
  isDateObject,
  localizeDate,
  militaryTime,
  isTimeString,
  regularTime,
  dateFromDay,
  subtractWeek,
  convertTime,
  extractDate,
  extractTime,
  formatDate,
  splitTime,
  weekdays,
  timeSort,
  tidyTime,
  zeroPad,
  addWeek,
  sameDay,
  addDays,
  HHMMSS,
  isDate,
};

export function getIsoDateString(schedule: { scheduledDate?: string; scheduledTime?: string }): string | undefined {
  let { scheduledDate } = schedule;
  if (!scheduledDate && schedule.scheduledTime) scheduledDate = extractDate(schedule.scheduledTime);
  if (!scheduledDate) return;

  const extractedTime = extractTime(schedule.scheduledTime);
  let isoDateString = extractDate(scheduledDate);
  if (isoDateString && extractedTime) isoDateString += `T${extractedTime}`;
  return isoDateString;
}

export function DateHHMM(date: string | number | Date): string {
  const dt = new Date(date);
  const secs = dt.getSeconds() + 60 * dt.getMinutes() + 60 * 60 * dt.getHours();
  return HHMMSS(secs, { displaySeconds: false });
}

/**
 * The UTC calendar date of `date` (the asOf instant: a `Date`, epoch milliseconds or an ISO date string). Required: a
 * missing or unreadable date throws a `RangeError`.
 */
export const getUTCdateString = (date: unknown): string => {
  const dateDate = readableDate('getUTCdateString', date);
  const monthNumber = dateDate.getUTCMonth() + 1;
  const utcMonth = monthNumber < 10 ? `0${monthNumber}` : `${monthNumber}`;
  return `${dateDate.getUTCFullYear()}-${zeroPad(utcMonth)}-${zeroPad(dateDate.getUTCDate())}`;
};

/** UTC midnight for the local calendar date of `date` (the asOf instant). Required: missing or unreadable throws a `RangeError`. */
export function timeUTC(date: unknown): number {
  const dateDate = readableDate('timeUTC', date);
  return Date.UTC(dateDate.getFullYear(), dateDate.getMonth(), dateDate.getDate());
}

function readableDate(helper: string, date: unknown): Date {
  if (!isDate(date) && !isISODateString(date)) throw asOfRequiredError(helper, 'date');
  return requiredAsOf(helper, date, 'date');
}

/** Offset `date` (the asOf instant) to local time. Required: missing or unreadable throws a `RangeError`. */
export function offsetDate(date: string | number | Date): Date {
  const targetTime = requiredAsOf('offsetDate', date, 'date');
  const tzDifference = targetTime.getTimezoneOffset();
  return new Date(targetTime.getTime() - tzDifference * 60 * 1000);
}

/** The offset local timestamp of `date` (the asOf instant). Required: missing or unreadable throws a `RangeError`. */
export function offsetTime(date: string | number | Date): number {
  requiredAsOf('offsetTime', date, 'date');
  return offsetDate(date).getTime();
}

export function isValidEmbargoDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (!isISODateString(value)) return false;
  // Must include a timezone indicator (Z or ±HH:MM offset)
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(value);
}

/**
 * Combine the time of day with `date` (the asOf instant). Required: a missing or unreadable date throws a `RangeError`.
 * Inside an engine, pass the call's instant.
 */
export function timeToDate(timeString: string | null | undefined, date: string | number | Date): Date {
  requiredAsOf('timeToDate', date, 'date');
  const [hours, minutes] = (timeString || '00:00').split(':').map((part) => Number(zeroPad(part)));
  const milliseconds = offsetDate(date).setHours(hours, minutes, 0, 0);
  return offsetDate(milliseconds);
}

export function minutesDifference(date1: Date | string | number, date2: Date | string | number, absolute = true) {
  const dt1 = new Date(date1);
  const dt2 = new Date(date2);
  const diff = (dt2.getTime() - dt1.getTime()) / 1000 / 60;
  // round the magnitude, so swapping the dates only flips the sign (Math.round alone rounds -0.5 up to 0)
  const minutes = Math.round(Math.abs(diff));
  if (absolute || diff >= 0) return minutes;
  return -minutes;
}

export function addMinutes(startDate: Date | string | number, minutes: number): Date {
  const date = new Date(startDate);
  return new Date(date.getTime() + minutes * 60000);
}

/**
 * A wall-clock `HH:MM` plus minutes, modulo a day: plain arithmetic on minutes past midnight, with no Date, no clock and
 * no zone, so a daylight-saving change on the day the code runs cannot move it. A
 * fraction of a minute is dropped, as the time is whole minutes; a value that is not a time gives '00:00'.
 */
export function addMinutesToTimeString(timeString?: unknown, minutes?: unknown): string {
  const validTimeString = extractTime(timeString);
  if (!validTimeString) return '00:00';
  const minutesToAdd = typeof minutes === 'number' && Number.isFinite(minutes) ? minutes : 0;
  const total = Math.floor(timeStringMinutes(validTimeString) + minutesToAdd);
  return dayMinutesToTimeString(((total % 1440) + 1440) % 1440);
}

export const dateTime = {
  addDays,
  addWeek,
  addMinutesToTimeString,
  convertTime,
  getIsoDateString,
  getUTCdateString,
  DateHHMM,
  extractDate,
  extractTime,
  formatDate,
  getDateByWeek,
  isISODateString,
  isValidEmbargoDate,
  isDate,
  isTimeString,
  offsetDate,
  offsetTime,
  sameDay,
  timeStringMinutes,
  timeToDate,
  timeUTC,
  validTimeValue,
  validDateString,
  timeValidation,
  dateValidation,
};
