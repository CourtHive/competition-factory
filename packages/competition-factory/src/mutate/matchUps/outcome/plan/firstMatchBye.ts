import { FIRST_MATCHUP, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { OutcomeView } from '../types';

/** A free pass left the winner eligible to lose their first match.
 * The loser already won, so this result alone supplied a consolation
 * BYE. When both had won before, the reservation survives the clear. */
export function firstMatchBye(view: OutcomeView) {
  const { targets, existing } = view;
  const side = existing.winningSide;
  const seat = targets.loserTargetSeat;
  return (
    !view.isTeam &&
    !view.line &&
    view.drawType === FIRST_MATCH_LOSER_CONSOLATION &&
    targets.source.roundNumber === 2 &&
    targets.loserLink?.linkCondition === FIRST_MATCHUP &&
    (side === 1 || side === 2) &&
    targets.priorWinsBefore[side] === 0 &&
    targets.priorWinsBefore[side === 1 ? 2 : 1] > 0 &&
    targets.loserMatchUpStatus === BYE &&
    !!seat?.bye &&
    !!seat.byeFromPropagation &&
    !seat.participantId
  );
}
