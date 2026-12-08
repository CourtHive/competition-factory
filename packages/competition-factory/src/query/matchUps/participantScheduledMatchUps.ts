import { extractDate, extractTime, timeSort } from '@Tools/dateTime';
import { hasSchedule } from '@Query/matchUp/hasSchedule';
import { validMatchUps } from '@Validators/validMatchUp';

// constants and types
import { INVALID_VALUES, MISSING_MATCHUPS } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * Retrieves the scheduled matchUps for participants.
 *
 * @param {Object} options - The options for retrieving scheduled match-ups.
 * @param {string[]} options.scheduleAttributes - The attributes to include in the schedule.
 * @param {HydratedMatchUp[]} options.matchUps - The match-ups to filter and sort.
 *
 * @returns {Object} - The scheduled match-ups organized by scheduled date and sorted by scheduled time.
 * @property {Object} scheduledMatchUps - The scheduled match-ups organized by scheduled date and sorted by scheduled time.
 * @property {string[]} scheduledMatchUps[date] - The match-ups scheduled for the specified date.
 */

type ParticiapntScheduledMatchUps<T> = {
  scheduleAttributes?: string[];
  matchUps?: T[];
};

export function participantScheduledMatchUps<T extends MatchUp | HydratedMatchUp>({
  scheduleAttributes = ['scheduledDate', 'scheduledTime'],
  matchUps = [],
}: ParticiapntScheduledMatchUps<T>) {
  if (!validMatchUps(matchUps)) return { error: MISSING_MATCHUPS };
  if (!Array.isArray(scheduleAttributes)) return { error: INVALID_VALUES };

  // a time-only matchUp whose scheduledTime is a bare time (HH:MM) has no date to be filed under: it is returned
  // in undatedMatchUps, sorted by time, rather than dropped
  const undatedMatchUps: T[] = [];
  const scheduledMatchUps = matchUps
    .filter(Boolean)
    .filter(({ schedule }) => hasSchedule({ schedule, scheduleAttributes }))
    .reduce((scheduled, matchUp) => {
      // the result is declared as a plain object; it is filled here keyed by date
      const dateMatchUps: Record<string, T[]> = scheduled;
      const { schedule } = matchUp;
      // a matchUp selected by any one schedule attribute is returned: a date-only matchUp under its date, and a
      // time-only matchUp under the date its ISO scheduledTime carries
      const date = extractDate(schedule?.scheduledDate) || extractDate(schedule?.scheduledTime);
      if (date) {
        if (dateMatchUps[date]) {
          dateMatchUps[date].push(matchUp);
        } else {
          dateMatchUps[date] = [matchUp];
        }
      } else {
        undatedMatchUps.push(matchUp);
      }
      return scheduled;
    }, {});

  // a matchUp without a time follows the timed matchUps of its date, in the order supplied
  const byTime = (a: T, b: T) => {
    const aTime = extractTime(a.schedule?.scheduledTime);
    const bTime = extractTime(b.schedule?.scheduledTime);
    if (!aTime || !bTime) return Number(!aTime) - Number(!bTime);
    return timeSort(aTime, bTime);
  };
  for (const date of Object.keys(scheduledMatchUps)) {
    (scheduledMatchUps as Record<string, T[]>)[date].sort(byTime);
  }
  undatedMatchUps.sort(byTime);

  return { ...SUCCESS, scheduledMatchUps, undatedMatchUps };
}
