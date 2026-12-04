import type { PointComponent } from '@Types/rankingTypes';

// Scale name for ranking points stored on participants
export const RANKING_POINTS = 'RANKING_POINTS';

// What a counting bucket sums when the policy names no `pointComponents`.
// `points` is an award's pre-summed total and never includes the quality-win
// bonus or a team line award: a quality-win bonus carries `qualityWinPoints`
// and a line award carries `linePoints`, each with no `points`, so all three
// are summed. The default totals agree with applyTournamentRankingPoints.
export const DEFAULT_POINT_COMPONENTS: PointComponent[] = ['points', 'qualityWinPoints', 'linePoints'];

// Bonus type identifiers
export const QUALITY_WIN = 'QUALITY_WIN';

// QualityWinProfile.rankingSnapshot — when an opponent's ranking is read
export const TOURNAMENT_START = 'tournamentStart';
export const MATCH_DATE = 'matchDate';
export const LATEST_AVAILABLE = 'latestAvailable';

// QualityWinProfile.unrankedOpponentBehavior
export const NO_BONUS = 'noBonus';
export const USE_DEFAULT_RANK = 'useDefaultRank';

// Doubles attribution modes
export const FULL_TO_EACH = 'fullToEach';
export const SPLIT_EVEN = 'splitEven';
export const TEAM_ONLY = 'teamOnly';

// Point decay functions (AggregationRules.decayFunction)
export const NO_DECAY = 'none';
export const LINEAR_DECAY = 'linear';
export const STEPPED_DECAY = 'stepped';

// RankingListWarning codes (generateRankingList onWarning)
export const UNORDERABLE_AGE_CATEGORY = 'UNORDERABLE_AGE_CATEGORY';
export const MISSING_PARTICIPANT_CONTEXT = 'MISSING_PARTICIPANT_CONTEXT';
export const MISSING_BIRTH_DATE = 'MISSING_BIRTH_DATE';

// Category scope field names (for specificity scoring)
export const CATEGORY_SCOPE_FIELDS = [
  'ageCategoryCodes',
  'genders',
  'categoryNames',
  'categoryTypes',
  'ratingTypes',
  'ballTypes',
  'wheelchairClasses',
  'subTypes',
] as const;

// Award profile scope fields (for specificity scoring)
export const PROFILE_SCOPE_FIELDS = [
  'eventTypes',
  'drawTypes',
  'drawSizes',
  'drawSize',
  'maxDrawSize',
  'stages',
  'stageSequences',
  'levels',
  'maxLevel',
  'flights',
  'maxFlightNumber',
  'participationOrder',
  'dateRanges',
] as const;

export const rankingConstants = {
  DEFAULT_POINT_COMPONENTS,
  RANKING_POINTS,
  QUALITY_WIN,
  TOURNAMENT_START,
  MATCH_DATE,
  LATEST_AVAILABLE,
  NO_BONUS,
  USE_DEFAULT_RANK,
  FULL_TO_EACH,
  SPLIT_EVEN,
  TEAM_ONLY,
  NO_DECAY,
  LINEAR_DECAY,
  STEPPED_DECAY,
  UNORDERABLE_AGE_CATEGORY,
  MISSING_PARTICIPANT_CONTEXT,
  MISSING_BIRTH_DATE,
  CATEGORY_SCOPE_FIELDS,
  PROFILE_SCOPE_FIELDS,
} as const;
