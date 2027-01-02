import { indexed, openSource } from './planShared';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { OutcomeView } from '../types';

/** A free pass left the winner eligible to lose their first match.
 * The loser already won, so this result alone supplied a consolation
 * BYE. When both had won before, the reservation survives the clear. */
export function firstMatchBye(view: OutcomeView) {
  return !view.isTeam && view.targets.source.roundNumber === 2 && loserReservedBye(view);
}

export function loserReservedBye(view: OutcomeView) {
  const { targets, existing } = view;
  const side = existing.winningSide;
  const seat = targets.loserTargetSeat;
  return (
    !view.line &&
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

export function firstLossFeed({ targets }: OutcomeView) {
  return (
    targets.loserLink?.linkCondition === FIRST_MATCHUP &&
    !!targets.loserLink.targetRoundNumber &&
    targets.loserMatchUpRoundNumber === targets.loserLink.targetRoundNumber
  );
}

/** A previous win bars a first loss even while the name is unknown.
 * The link identifies the seat, so no participant crosses structures. */
export function unnamedLoserBye(view: OutcomeView, winner?: number) {
  const { targets } = view;
  const { loserStructureId, loserTargetDrawPosition } = targets;
  if (
    view.line ||
    !openSource(view) ||
    (winner !== 1 && winner !== 2) ||
    !firstLossFeed(view) ||
    !targets.loserTargetSeat?.free ||
    !loserStructureId ||
    !loserTargetDrawPosition
  )
    return;
  const lost = winner === 1 ? 2 : 1;
  if (!targets.sideParticipantIds[lost] && targets.priorWinsBefore[lost] > 0)
    return { structureId: loserStructureId, drawPosition: loserTargetDrawPosition };
  return undefined;
}

export function reservedFirstMatchBye(view: OutcomeView) {
  const { targets } = view;
  // Neither player can lose a first match here. The reserved place
  // was a BYE before this result and still has no eligible loser.
  return (
    (!view.isTeam ||
      (!view.participants.requireForScoring && (!targets.sideParticipantIds[1] || !targets.sideParticipantIds[2]))) &&
    !view.line &&
    targets.loserLink?.linkCondition === FIRST_MATCHUP &&
    targets.priorWinsBefore[1] > 0 &&
    targets.priorWinsBefore[2] > 0 &&
    targets.loserMatchUpStatus === BYE &&
    targets.loserTargetSeat?.bye &&
    targets.loserTargetSeat.byeFromPropagation
  );
}

// A double exit sends nobody to a feed arm. The existing first-loss
// reservation stays there even when other double exits travel as exits.
export function doubleExitKeepsFirstMatchBye(view: OutcomeView) {
  return view.draw.propagatesByeOnDoubleExit || !!indexed(view, view.targets.loserMatchUpId)?.hasFedDrawPosition;
}
