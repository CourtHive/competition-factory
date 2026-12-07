import { findMatchupFormatAverageTimes } from '@Acquire/findMatchUpFormatTimes';
import { findCategoryTiming } from '@Acquire/findCategoryTiming';
import { eventOverrideMinutes } from './eventOverrideMinutes';

import type { SchedulingDefaultTimes, SchedulingPolicy } from '@Types/factoryTypes';
import type { TournamentScheduleTiming } from '@Types/tournamentTypes';

export type FormatTimingArgs = {
  tournamentScheduling?: TournamentScheduleTiming;
  eventScheduling?: TournamentScheduleTiming;
  defaultTiming?: SchedulingDefaultTimes;
  matchUpFormat?: string;
  categoryName?: string;
  categoryType?: string;
  policy?: SchedulingPolicy;
};

export function getMatchUpFormatAverageTimes({
  matchUpFormat,
  categoryName,
  categoryType,

  defaultTiming,
  tournamentScheduling,
  eventScheduling,
  policy,
}: FormatTimingArgs) {
  // a stored block that is not a list of category times (a bare `{ minutes }`) is read as no event timing, as
  // `findCategoryTiming` reads every other non-list block
  const eventBlock =
    eventScheduling?.matchUpAverageTimes &&
    findMatchupFormatAverageTimes({
      ...eventScheduling,
      matchUpFormat,
    });
  const eventAverageTimes = Array.isArray(eventBlock) ? eventBlock.map(eventOverrideMinutes) : undefined;

  const tournamentAverageTimes =
    tournamentScheduling?.matchUpAverageTimes &&
    findMatchupFormatAverageTimes({
      ...tournamentScheduling,
      matchUpFormat,
    });

  const policyAverageTimes =
    policy?.matchUpAverageTimes &&
    findMatchupFormatAverageTimes({
      ...policy,
      matchUpFormat,
    });

  const timesBlockArray = [
    eventAverageTimes,
    tournamentAverageTimes,
    policyAverageTimes,
    policy?.defaultTimes?.averageTimes,
    defaultTiming?.averageTimes,
  ];

  return findCategoryTiming({
    categoryName,
    categoryType,
    timesBlockArray,
  });
}
