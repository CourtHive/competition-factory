import { isDoubleExit } from '@Validators/isExit';
import { reservedForArrival, earnedWhenOpen } from './placementClaims';
import { indexed } from './planShared';

// constants and types
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { OutcomeView } from '../types';

const filled = (side?: HydratedSide) => !!side?.participantId || !!side?.bye;

const sideOf = (matchUp: HydratedMatchUp, sideNumber: number) =>
  matchUp.sides?.find((side) => side.sideNumber === sideNumber);

// A name can still be missing after a BYE has sent a numbered winner.
// Follow the position only inside the same structure. A number reserved
// by a link must first have been won here.
function throughBye(view: OutcomeView, from: HydratedMatchUp, target: HydratedMatchUp) {
  if (
    view.participants.requireForScoring ||
    from.structureId !== target.structureId ||
    from.winnerMatchUpId !== target.matchUpId
  )
    return false;
  const other = from.sides?.find((s) => !s.bye);
  const position = other?.drawPosition;
  return !!(
    position &&
    !other.qualifier &&
    target.drawPositions?.includes(position) &&
    (!reservedForArrival(view, target, position) || earnedWhenOpen(view, from, position))
  );
}

function sendsLater(view: OutcomeView, matchUp: HydratedMatchUp, target: HydratedMatchUp) {
  if (matchUp.winningSide || isDoubleExit(matchUp.matchUpStatus)) return false;
  if (matchUp.matchUpStatus !== BYE) return true;
  return ![1, 2].every((side) => filled(sideOf(matchUp, side))) && !throughBye(view, matchUp, target);
}

/**
 * The sides of a matchUp whose participant still has to come from another matchUp: a qualifier not yet known, or the
 * winner or loser of a matchUp not yet decided. A place nobody has been named for is not one of them, nor is a side that
 * nobody will reach, its feeder having ended in a double exit. `settled` answers for the empty sides alone, before the
 * draw is searched for who can still come.
 */
export function awaitedSides(view: OutcomeView, matchUpId?: string, settled?: (empty: number[]) => boolean): number[] {
  const matchUp = indexed(view, matchUpId);
  if (!matchUp || matchUp.matchUpStatus === BYE) return [];
  const empty = [1, 2].filter((sideNumber) => !filled(sideOf(matchUp, sideNumber)));
  if (!empty.length || settled?.(empty)) return [];
  const sendsHere = (m: HydratedMatchUp) =>
    !m.collectionId &&
    (m.winnerMatchUpId === matchUp.matchUpId || m.loserMatchUpId === matchUp.matchUpId) &&
    sendsLater(view, m, matchUp);
  if (view.inContextDrawMatchUps?.some(sendsHere)) return empty;
  return empty.filter((sideNumber) => sideOf(matchUp, sideNumber)?.qualifier);
}
