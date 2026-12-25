import { isDoubleExit } from '@Validators/isExit';
import { bareResultRequest } from './planShared';

// constants and types
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { PlanArgs } from '../types';

/** A double exit has no winning side to withdraw. Both of its feeds
 * still depend on the old status and must be released before re-entry. */
export function relabelsDoubleExit({ view, request, write }: PlanArgs) {
  // An earlier winner may already have reserved the consolation BYE.
  // Re-entering a later round cannot take ownership of that reservation.
  if (view.targets.loserLink?.linkCondition === FIRST_MATCHUP && view.targets.source.roundNumber !== 1) return false;
  return (
    !view.isTeam &&
    !view.existing.winningSide &&
    isDoubleExit(view.existing.matchUpStatus) &&
    isDoubleExit(request.matchUpStatus) &&
    write?.matchUpStatus === request.matchUpStatus &&
    request.matchUpStatus !== view.existing.matchUpStatus &&
    bareResultRequest(request)
  );
}
