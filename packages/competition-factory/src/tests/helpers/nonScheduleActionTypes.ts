import {
  CHECK_IN,
  EXIT,
  STATUS,
  CLEAR_SCHEDULE,
  SCHEDULE_DATE,
  SCHEDULE_LOCK,
  SCHEDULE_TIME,
  SCOREKEEPER,
} from '@Constants/matchUpActionConstants';

const SCHEDULE_ACTION_TYPES = new Set<string>([
  SCHEDULE_DATE,
  SCHEDULE_TIME,
  CLEAR_SCHEDULE,
  SCHEDULE_LOCK,
  CHECK_IN,
  SCOREKEEPER,
]);

// The line-up suites check assignment, substitution and the scoring forms.
// Scheduling and complete calls have their own tests in scheduleMatchUpActions and teamResultOffers.
export function nonScheduleActionTypes(
  validActions: { type: string; payload?: { [key: string]: unknown } }[] = [],
): string[] {
  return validActions
    .filter(({ type, payload }) => {
      if (SCHEDULE_ACTION_TYPES.has(type)) return false;
      if (type !== EXIT && type !== STATUS) return true;
      return !(payload?.outcome as { matchUpStatus?: string } | undefined)?.matchUpStatus;
    })
    .map(({ type }) => type);
}
