import { extractDate, extractTime } from '@Tools/dateTime';

// types
import type { ScheduleProfileDate } from '@Types/tournamentTypes';
import { HydratedMatchUp } from '@Types/hydrated';

/** What the sort reads: the schedule, and the coordinates of the round for the scheduling-profile order. */
type ScheduleSortable = {
  schedule?: { scheduledDate?: string; scheduledTime?: string; timeOrder?: number };
  structureId?: string;
  roundNumber?: number;
  eventId?: string;
  drawId?: string;
};

type ScheduledSortedMatchUpsArgs<T extends ScheduleSortable> = {
  schedulingProfile?: any[];
  matchUps: T[];
};
export function scheduledSortedMatchUps<T extends ScheduleSortable = HydratedMatchUp>({
  schedulingProfile,
  matchUps = [],
}: ScheduledSortedMatchUpsArgs<T>): T[] {
  const profileHash: Record<string, number> = {};

  // hash is used to store a sort order value for scheduled rounds
  const getHash = ({ eventId, drawId, structureId, roundNumber }: Omit<ScheduleSortable, 'schedule'>) => {
    // every coordinate is delimited: structure S1 round 2 and structure S round 12 are different rounds
    return `${eventId}|${drawId}|${structureId}|${roundNumber}`;
  };

  if (schedulingProfile?.length) {
    // a stored date without venues, or a venue without rounds, profiles nothing
    const roundsGroupings = schedulingProfile.flatMap(({ venues }: ScheduleProfileDate) =>
      (venues ?? []).map(({ rounds }) => rounds ?? []),
    );

    roundsGroupings.forEach((grouping) => {
      const sortedRounds = grouping.toSorted((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      sortedRounds.forEach(({ eventId, drawId, structureId, roundNumber }, index) => {
        const hash = getHash({ eventId, drawId, structureId, roundNumber });
        profileHash[hash] = index;
      });
    });
  }

  const sortedMatchUps: T[] = [];
  const dateGroups: Record<string, T[]> = { noScheduledDate: [] };

  // 1. Segregate matchUps by date (date can come from schedule.scheduledDate or schedule.scheduledTime)
  for (const matchUp of matchUps) {
    const schedule = matchUp.schedule ?? {};
    const scheduledDate =
      (schedule.scheduledDate && extractDate(schedule.scheduledDate)) ||
      (schedule.scheduledTime && extractDate(schedule.scheduledTime)) ||
      'noScheduledDate';

    if (!dateGroups[scheduledDate]) dateGroups[scheduledDate] = [];
    dateGroups[scheduledDate].push(matchUp);
  }

  // this works because all dates are strings and 'noScheduledDate' sorts to last after numeric strings
  const sortedDateKeys = Object.keys(dateGroups).sort((a, b) => a.localeCompare(b));

  // 2. For each date group, sort all matchUps by time
  for (const scheduledDate of sortedDateKeys) {
    const dateGroup = dateGroups[scheduledDate];

    const timeGroups: Record<string, T[]> = { noScheduledTime: [] };

    for (const matchUp of dateGroup) {
      const schedule = matchUp.schedule ?? {};
      const scheduledTime = (schedule.scheduledTime && extractTime(schedule.scheduledTime)) || 'noScheduledTime';

      if (!timeGroups[scheduledTime]) timeGroups[scheduledTime] = [];
      timeGroups[scheduledTime].push(matchUp);
    }

    // for each time group, sort sub-structure group matchUps by round number
    for (const timeKey of Object.keys(timeGroups)) {
      const timeGroup = timeGroups[timeKey];
      const sortedTimeGroup = timeGroup.toSorted((a, b) => (a['roundNumber'] || 0) - (b['roundNumber'] || 0));
      timeGroups[timeKey] = sortedTimeGroup;
    }

    // this works because all times are strings '00:00' and 'noScheduledTime' sorts to last after numeric strings
    const sortedTimeKeys = Object.keys(timeGroups).sort((a, b) => a.localeCompare(b));

    // 3. for each time group, sort all matchUps by their stated order within the block (schedule.timeOrder), then by
    // hash values derived from rounds group order
    for (const scheduledTime of sortedTimeKeys) {
      const timeGroup = timeGroups[scheduledTime];

      // a matchUp without a timeOrder follows every ordered matchUp in its block; a tie keeps the order below
      const timeOrder = (matchUp: T) => matchUp.schedule?.timeOrder ?? Number.POSITIVE_INFINITY;
      // a round the profile does not list follows every profiled round (it sorted level with the first); order kept
      const sortValue = (matchUp: T) => profileHash[getHash(matchUp)] ?? Number.POSITIVE_INFINITY;
      const compare = (valueA: number, valueB: number) => (valueA === valueB ? 0 : valueA - valueB);
      timeGroup.sort((a, b) => compare(timeOrder(a), timeOrder(b)) || compare(sortValue(a), sortValue(b)));

      sortedMatchUps.push(...timeGroup);
    }
  }

  return sortedMatchUps;
}
