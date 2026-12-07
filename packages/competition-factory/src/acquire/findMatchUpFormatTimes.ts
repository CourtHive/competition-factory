import type { SchedulingCategoryTimes, SchedulingRecoveryTimes } from '@Types/factoryTypes';

type FlatMinutes = { minutes: number };

export function findMatchupFormatAverageTimes<T extends SchedulingCategoryTimes[] | FlatMinutes>(params?: {
  matchUpAverageTimes?: { matchUpFormatCodes?: string[]; averageTimes?: T }[];
  matchUpFormat?: string;
}): T | undefined {
  const { matchUpAverageTimes, matchUpFormat } = params ?? {};
  // A definition applies to the exact code it lists, never to a code it is a prefix of: `SET3-S:6/TB7` and
  // `SET3-S:6/TB7-F:TB10` are different formats with different times. The first definition listing the code wins.
  if (matchUpFormat === undefined || !Array.isArray(matchUpAverageTimes)) return undefined;
  const targetDefinition = matchUpAverageTimes.find(
    (definition) => definition?.matchUpFormatCodes?.includes(matchUpFormat) && definition.averageTimes,
  );
  return targetDefinition?.averageTimes;
}

export function findMatchupFormatRecoveryTimes<T extends SchedulingRecoveryTimes[] | FlatMinutes>(params?: {
  matchUpRecoveryTimes?: {
    matchUpFormatCodes?: string[];
    averageTimes?: { greaterThan?: number; lessThan?: number };
    recoveryTimes?: T;
  }[];
  averageMinutes?: number;
  matchUpFormat?: string;
}): T | undefined {
  const { matchUpRecoveryTimes, averageMinutes, matchUpFormat } = params ?? {};
  return matchUpRecoveryTimes?.find(({ matchUpFormatCodes, averageTimes, recoveryTimes }) => {
    if (averageTimes && averageMinutes) {
      const { greaterThan = 0, lessThan = 360 } = averageTimes;
      if (averageMinutes > greaterThan && averageMinutes < lessThan) return true;
    }
    return matchUpFormatCodes?.find((code) => code === matchUpFormat) && recoveryTimes;
  })?.recoveryTimes;
}
