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
  // TODO(B10): A flat minutes block returned by lookup throws here when treated as a list.
  const eventAverageTimes =
    eventScheduling?.matchUpAverageTimes &&
    findMatchupFormatAverageTimes({
      ...eventScheduling,
      matchUpFormat,
    })?.map(eventOverrideMinutes);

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
