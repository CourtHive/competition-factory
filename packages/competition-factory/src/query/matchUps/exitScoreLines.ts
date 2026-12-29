import { isAnyExit } from '@Validators/isExit';
import { ABANDONED, CANCELLED } from '@Constants/matchUpStatusConstants';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';

// types
import type { MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';

export const EXIT_SCORE_LINES = 'exitScoreLines';

export function teamDecisionStands(status?: MatchUpStatusUnion) {
  return isAnyExit(status) || status === ABANDONED || status === CANCELLED;
}

// Only needed once results entered after an exit coexist with points earned before it.
export function exitScoreLines(match: MatchUp): string[] | undefined {
  const ids = firstClassOrExtension({ element: match, attribute: '_' + EXIT_SCORE_LINES, name: EXIT_SCORE_LINES });
  return Array.isArray(ids) ? ids : undefined;
}
