import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';

/** Whether the lines put an undecided team match in progress. A cancelled line or a dead rubber alone does not. */
export const linesInPlay = (tieMatchUps?: MatchUp[]) => !!isActiveMatchUp({ matchUpStatus: TO_BE_PLAYED, tieMatchUps });

/**
 * A line two seated teams have played holds both of them in their match, also where an exit carried there decides it:
 * taking one out would erase the line, or leave it to a team that did not play it.
 */
export function heldByPlayedLine(matchUp?: Pick<HydratedMatchUp, 'tieMatchUps' | 'sides'>): boolean {
  if (!matchUp?.tieMatchUps?.length) return false;
  const teams = matchUp.sides?.filter((side) => side?.participantId ?? side?.participant?.participantId) ?? [];
  return teams.length === 2 && linesInPlay(matchUp.tieMatchUps);
}
