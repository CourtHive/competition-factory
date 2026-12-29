import { isAnyExit } from '@Validators/isExit';
import { ABANDONED, CANCELLED } from '@Constants/matchUpStatusConstants';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';

// types
import type { MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';

export const EXIT_SCORE_LINES = 'exitScoreLines';

export function teamDecisionStands(status?: MatchUpStatusUnion) {
  return isAnyExit(status) || status === ABANDONED || status === CANCELLED;
}

// A team score entered directly needs an empty list once a later line has a result.
export function exitScoreLines(match: MatchUp): string[] | undefined {
  const ids = firstClassOrExtension({ element: match, attribute: '_' + EXIT_SCORE_LINES, name: EXIT_SCORE_LINES });
  // Hydration omits an empty array at the top level. Keep an explicit empty list inside its value.
  const lines = Array.isArray(ids) ? ids : ids?.lineIds;
  return Array.isArray(lines) ? lines : undefined;
}
