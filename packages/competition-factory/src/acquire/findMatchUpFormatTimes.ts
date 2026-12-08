import { stringify } from '@Helpers/matchUpFormatCode/stringify';
import { parse } from '@Helpers/matchUpFormatCode/parse';

import type { SchedulingCategoryTimes, SchedulingRecoveryTimes } from '@Types/factoryTypes';

type FlatMinutes = { minutes: number };

// one spelling per format: a code is compared as it parses and stringifies, so `SET3-S:6/TB7` written with redundant
// parts matches its canonical form; a code that does not parse is compared as written
// (cached by code: these lookups run once per matchUp while scheduling)
const canonicalCodes = new Map<string, string>();
const canonical = (code?: string) => {
  if (code === undefined) return undefined;
  let value = canonicalCodes.get(code);
  if (value === undefined) {
    value = stringify(parse(code)) ?? code;
    canonicalCodes.set(code, value);
  }
  return value;
};
const listsFormat = (codes: string[] | undefined, format: string | undefined) =>
  format !== undefined && !!codes?.some((code) => canonical(code) === format);

export function findMatchupFormatAverageTimes<T extends SchedulingCategoryTimes[] | FlatMinutes>(params?: {
  matchUpAverageTimes?: { matchUpFormatCodes?: string[]; averageTimes?: T }[];
  matchUpFormat?: string;
}): T | undefined {
  const { matchUpAverageTimes, matchUpFormat } = params ?? {};
  // A definition applies to the format it lists, never to a format its code is a prefix of: `SET3-S:6/TB7` and
  // `SET3-S:6/TB7-F:TB10` are different formats with different times. The first definition listing the format wins.
  if (matchUpFormat === undefined || !Array.isArray(matchUpAverageTimes)) return undefined;
  const format = canonical(matchUpFormat);
  const targetDefinition = matchUpAverageTimes.find(
    (definition) => listsFormat(definition?.matchUpFormatCodes, format) && definition.averageTimes,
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
  if (!Array.isArray(matchUpRecoveryTimes)) return undefined;
  const format = canonical(matchUpFormat);
  // a rule naming the format outranks a minutes-range rule, wherever each is listed: the most specific rule wins
  const formatRule = matchUpRecoveryTimes.find(
    ({ matchUpFormatCodes, recoveryTimes }) => recoveryTimes && listsFormat(matchUpFormatCodes, format),
  );
  if (formatRule) return formatRule.recoveryTimes;
  return matchUpRecoveryTimes.find(({ averageTimes, recoveryTimes }) => {
    if (!recoveryTimes || !averageTimes || !averageMinutes) return false;
    const { greaterThan = 0, lessThan = 360 } = averageTimes;
    return averageMinutes > greaterThan && averageMinutes < lessThan;
  })?.recoveryTimes;
}
