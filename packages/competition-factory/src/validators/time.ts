import { canonicalTime } from '@Tools/canonicalClock';

// types
import type { Availability } from '@Types/tournamentTypes';

function getInt(value: string) {
  return parseInt(value);
}

/** Both are times (scheduling-pipeline.md § 9.9) and the end does not come before the start. */
export function validTimePeriod({ startTime = '', endTime = '' }: { startTime?: unknown; endTime?: unknown } = {}) {
  const start = canonicalTime(startTime);
  const end = canonicalTime(endTime);
  // canonical HH:MM orders as a string
  return !!start && !!end && end >= start;
}

// sorts validated availability: validDateAvailability refuses a window without a startTime
export function startTimeSort(a: Pick<Availability, 'startTime'>, b: Pick<Availability, 'startTime'>) {
  const [startHourA, startMinuteA] = a.startTime!.split(':').map(getInt);
  const [startHourB, startMinuteB] = b.startTime!.split(':').map(getInt);
  if (startHourA < startHourB) return -1;
  if (startHourA > startHourB) return 1;
  if (startMinuteA < startMinuteB) return -1;
  if (startMinuteA > startMinuteB) return 1;
  return 0;
}
