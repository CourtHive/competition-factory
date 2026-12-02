export { validateScore } from '@Scoring/analysis/validateScore';

export {
  getSetComplement,
  getTiebreakComplement,
  getMaxSetScore,
} from '@Helpers/matchUpFormatCode/setRules/setComplement';
export { retainScoreForFormat } from '@Query/matchUp/retainScoreForFormat';
export type { RetainScoreArgs, RetainedScore } from '@Query/matchUp/retainScoreForFormat';
export { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
export { checkSetIsComplete } from '@Helpers/matchUpFormatCode/setRules/setCompletion';
export { analyzeScore } from '@Scoring/analysis/analyzeScore';
export { parseScoreString } from '@Scoring/parse/parseScoreString';
export { analyzeSet } from '@Query/matchUp/analyzeSet';

// Point-by-point scoring and statistics functions are on tools.scoring; their types stay here
export type { GetScoreOptions } from '@Scoring/v1/getScore';

export type {
  CalculatedStat,
  MatchStatistics,
  StatisticsOptions,
  StatCounters,
  StatObject,
} from '@Scoring/statistics/types';
