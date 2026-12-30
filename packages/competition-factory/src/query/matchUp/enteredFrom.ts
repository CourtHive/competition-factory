import { heldByPlayedLine, linesInPlay } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { hasEarnedResult } from './loserResults';
import { isAnyExit } from '@Validators/isExit';

// constants and types
import { BYE, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

type Matches = { inContextDrawMatchUps?: HydratedMatchUp[] };

export const indexed = (view: Matches, matchUpId?: string) =>
  view.inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);

/**
 * A result somebody entered: on the matchUp, or on a line of a team's, also where the team still waits there for its
 * opponent. A produced or carried exit is not one.
 */
export const entered = (matchUp: HydratedMatchUp) =>
  heldByPlayedLine(matchUp) ||
  (matchUp.matchUpStatus === IN_PROGRESS && linesInPlay(matchUp.tieMatchUps)) ||
  (matchUp.matchUpStatus !== BYE && hasEarnedResult(matchUp));

/** the first entered result met from `matchUp` on, past what was only awarded */
export function enteredFrom(view: Matches, matchUp?: HydratedMatchUp): string | undefined {
  const seen = new Set<string>();
  while (matchUp && !seen.has(matchUp.matchUpId)) {
    if (entered(matchUp)) return matchUp.matchUpId;
    if (!matchUp.winningSide && !isAnyExit(matchUp.matchUpStatus) && matchUp.matchUpStatus !== BYE) return undefined;
    seen.add(matchUp.matchUpId);
    matchUp = indexed(view, matchUp.winnerMatchUpId);
  }
  return undefined;
}
