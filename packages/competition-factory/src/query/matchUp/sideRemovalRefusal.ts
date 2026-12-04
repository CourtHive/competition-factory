import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants and types
import { completedMatchUpStatuses, DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_REMOVE_PARTICIPANTS } from '@Constants/errorConditionConstants';
import type { MatchUp } from '@Types/tournamentTypes';

/** Whether an AD_HOC matchUp holds a result: a winner, a score with a value, or a completed or double-exit status. */
export function hasRecordedResult(matchUp?: MatchUp): boolean {
  const matchUpStatus = matchUp?.matchUpStatus;
  return (
    !!matchUp?.winningSide ||
    !!matchUp?.score?.scoreStringSide1 ||
    checkScoreHasValue({ matchUp }) ||
    (!!matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)) ||
    matchUpStatus === DOUBLE_WALKOVER ||
    matchUpStatus === DOUBLE_DEFAULT
  );
}

/** Whether the side (or, with no `sideNumber`, either side) holds a participant to remove. */
export function hasSideParticipant(matchUp?: MatchUp, sideNumber?: number): boolean {
  const sides = matchUp?.sides ?? [];
  const sideGiven = sideNumber !== undefined && sideNumber !== null;
  return sides.some((side) => (!sideGiven || side.sideNumber === sideNumber) && !!side.participantId);
}

/**
 * Why a participant cannot be removed from an AD_HOC matchUp's side, or undefined when it can.
 *
 * A result names its winner by side, so removing a participant from a matchUp holding one would leave the result
 * standing for a side nobody holds (WINNING_SIDE_WITHOUT_PARTICIPANT). Clear the result first. A side that holds
 * nobody has nothing to remove. Both refusals write nothing and send no notice, and `matchUpActions` offers
 * `REMOVE_PARTICIPANT` only where neither applies.
 */
export function sideRemovalRefusal(matchUp?: MatchUp, sideNumber?: number) {
  if (hasRecordedResult(matchUp)) {
    return { error: CANNOT_REMOVE_PARTICIPANTS, info: 'matchUp has completed status or score' };
  }
  if (!hasSideParticipant(matchUp, sideNumber)) {
    return { error: CANNOT_REMOVE_PARTICIPANTS, info: 'no participant is assigned to the side' };
  }
  return undefined;
}
