import { recoveryWindows } from '@Query/matchUp/getMatchUpScheduleDetails';
import { definedAttributes } from '@Tools/definedAttributes';
import { getIsoDateString } from '@Tools/dateTime';

// types
import type { HydratedMatchUpSchedule } from '@Types/tournamentTypes';

type Schedule = HydratedMatchUpSchedule;

// the play of a line is its own: when it was called, started, ended or scored is never its dual's, nor is a conflict
// found for the dual
const LINE_FIELDS = new Set([
  'calledAt',
  'startTime',
  'endTime',
  'scoredTime',
  'milliseconds',
  'time',
  'endDate',
  'scheduleConflict',
]);
// a court is named within a venue: a line given a venue or a court of its own takes none of these from its dual
const COURT_FIELDS = new Set([
  'venueId',
  'venueName',
  'venueAbbreviation',
  'courtId',
  'courtName',
  'courtOrder',
  'allocatedCourts',
]);
// what follows from a scheduled time goes with that time, from the line or from its dual, never a mix of the two
const TIME_FIELDS = new Set([
  'scheduledTime',
  'timeOrder',
  'timeModifiers',
  'averageMinutes',
  'recoveryMinutes',
  'typeChangeRecoveryMinutes',
  'timeAfterRecovery',
  'typeChangeTimeAfterRecovery',
]);
// what follows from a date and a time together: refigured when the date and the time come from different schedules
const DATE_TIME_FIELDS = new Set(['isoDateString', 'dateAfterRecovery', 'typeChangeDateAfterRecovery']);

const valueOf = (schedule: Schedule, key: string): unknown => (schedule as Record<string, unknown>)[key];
const hasValue = (schedule: Schedule, key: string) => {
  const value = valueOf(schedule, key);
  return value !== undefined && value !== null && value !== '';
};

/**
 * Where and when a TEAM line is played, for its players' schedule: each field from the line's own schedule, and a
 * field the line lacks from its dual's. A line with neither date nor time stands at its dual's date and time; a line
 * with a time of its own and no date is on its dual's date at its own time. Fields that go together are taken
 * together: a court with its venue, and recovery times with the scheduled time they follow from. The play of a line,
 * when it started, ended or was scored, is the line's alone.
 */
export function lineScheduleOf({
  lineSchedule,
  dualSchedule,
}: {
  lineSchedule?: Schedule;
  dualSchedule?: Schedule;
}): Schedule {
  const line = lineSchedule ?? {};
  const dual = dualSchedule ?? {};

  const timeSource = hasValue(line, 'scheduledTime') ? line : dual;
  const dateSource = hasValue(line, 'scheduledDate') ? line : dual;
  const courtSource = [...COURT_FIELDS].some((key) => hasValue(line, key)) ? line : dual;

  const sourceOf = (key: string) => {
    if (LINE_FIELDS.has(key)) return line;
    if (COURT_FIELDS.has(key)) return courtSource;
    if (TIME_FIELDS.has(key)) return timeSource;
    if (DATE_TIME_FIELDS.has(key)) return timeSource === dateSource ? timeSource : undefined;
    if (key === 'scheduledDate') return dateSource;
    return hasValue(line, key) ? line : dual;
  };

  const merged: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(dual), ...Object.keys(line)])) {
    const source = sourceOf(key);
    if (source && hasValue(source, key)) merged[key] = valueOf(source, key);
  }
  const schedule = merged as Schedule;

  // a time taken on a date from the other schedule: its date-and-time fields are figured afresh for that date
  if (timeSource !== dateSource && hasValue(schedule, 'scheduledDate') && hasValue(schedule, 'scheduledTime')) {
    const isoDateString = getIsoDateString(schedule);
    const timed = hasValue(timeSource, 'timeAfterRecovery') || hasValue(timeSource, 'typeChangeTimeAfterRecovery');
    const { dateAfterRecovery, typeChangeDateAfterRecovery } = timed
      ? recoveryWindows({
          typeChangeRecoveryMinutes: timeSource.typeChangeRecoveryMinutes,
          recoveryMinutes: timeSource.recoveryMinutes,
          averageMinutes: timeSource.averageMinutes,
          scheduledDate: schedule.scheduledDate,
          scheduledTime: timeSource.scheduledTime,
          endTime: timeSource.endTime,
        })
      : {};
    Object.assign(schedule, definedAttributes({ isoDateString, dateAfterRecovery, typeChangeDateAfterRecovery }));
  }

  return schedule;
}
