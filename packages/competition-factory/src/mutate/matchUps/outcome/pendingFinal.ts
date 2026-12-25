import { noScoreSubmitted } from './noScoreSubmitted';
import { holdsReasons } from './reasons';

// constants and types
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';

/** Both links lead to the same empty rematch. An older propagated BYE,
 * a held result or an occupied seat still needs its ordinary withdrawal. */
export function unusedDecider(final: MatchUp, target: HydratedMatchUp): boolean {
  return (
    final.winnerMatchUpId === target.matchUpId &&
    final.loserMatchUpId === target.matchUpId &&
    target.matchUpStatus === TO_BE_PLAYED &&
    !target.winningSide &&
    !target.sideExitProvenance &&
    !holdsReasons(target) &&
    noScoreSubmitted(target.score) &&
    !target.sides?.some((side) => side.participantId || side.bye || side.qualifier)
  );
}

/** A pending award sent nothing over either link. Clearing it must
 * leave the untouched Decider alone, including its score and clock. */
export function pendingFinal(final?: MatchUp, target?: HydratedMatchUp): boolean {
  return (
    !!final &&
    !!target &&
    !final.winningSide &&
    !final.drawPositions?.some(Boolean) &&
    (final.matchUpStatus === WALKOVER || final.matchUpStatus === DEFAULTED) &&
    unusedDecider(final, target)
  );
}
