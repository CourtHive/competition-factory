/**
 * A recorded start or end of play in the string form the schedule declares. A string is kept as written; epoch
 * milliseconds (zero included) or a Date become an ISO date-time, as `matchUpDuration` reads them; anything else is
 * not a time and yields undefined, so no non-string value reaches `schedule.startTime` / `schedule.endTime`.
 */
export function playTimeValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  let date: Date | undefined;
  if (typeof value === 'number') date = new Date(value);
  else if (value instanceof Date) date = value;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
}
