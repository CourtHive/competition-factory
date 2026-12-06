import type { SchedulingCategoryTimes, SchedulingRecoveryTimes } from '@Types/factoryTypes';

type FlatMinutes = { minutes: number };

export function findMatchupFormatAverageTimes<T extends SchedulingCategoryTimes[] | FlatMinutes>(params?: {
  matchUpAverageTimes?: { matchUpFormatCodes?: string[]; averageTimes?: T }[];
  matchUpFormat?: string;
}): T | undefined {
  const { matchUpAverageTimes, matchUpFormat } = params ?? {};
  // first find all matchUpAverageTime definitions which include matchUpFormats...
  // ... that either exactly match or start with the target matchUpFormat.
  // TODO(B10): Only an exact code matches. A table keyed by a format prefix is skipped.
  const codeMatches =
    matchUpAverageTimes
      ?.map(({ matchUpFormatCodes }) => {
        return matchUpFormatCodes?.filter((code) => code === matchUpFormat);
      })
      .flat()
      .filter(Boolean)
      // sort by length; shortest first; prioritize first match
      .sort((a, b) => (a?.length || 0) - (b?.length || 0)) ?? [];

  // determine if there is an exact match
  const exactCodeMatch = codeMatches.includes(matchUpFormat);
  // select the exact match or the shortest code which matches
  const targetCode = exactCodeMatch ? matchUpFormat : codeMatches[0];
  const targetDefinition = matchUpAverageTimes?.find(
    ({ matchUpFormatCodes, averageTimes }) => matchUpFormatCodes?.find((code) => targetCode === code) && averageTimes,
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
