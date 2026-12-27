import { indexed } from './planShared';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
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

// A double exit sends nobody to a feed arm. The existing first-loss
// reservation stays there even when other double exits travel as exits.
export function doubleExitKeepsFirstMatchBye(view: OutcomeView) {
  return view.draw.propagatesByeOnDoubleExit || !!indexed(view, view.targets.loserMatchUpId)?.hasFedDrawPosition;
}
