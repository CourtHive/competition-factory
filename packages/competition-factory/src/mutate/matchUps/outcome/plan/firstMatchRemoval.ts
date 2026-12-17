import { includesMatchUpStatuses } from '@Mutate/drawDefinitions/matchUpGovernor/includesMatchUpStatuses';
import { indexed, sideDrawPosition, storedLoserId } from './planShared';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';

// constants and types
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { OutcomeView } from '../types';

/**
 * What a result taken back leaves on the seat a FIRST_MATCHUP link feeds (v1's `removeDirectedParticipants`):
 *  - `vacated`: the loser's first match was this one, so they hold the seat and leave it, as across any other link;
 *  - `reserved`: the loser had won before and was kept out, and the winner had too, so the BYE reserved there stands.
 * Undefined where v1 reads the winner as given a free pass (a BYE, or an exit with nothing played) and clears a seat of
 * the loser's matchUp itself, and for any other holder of the seat: v1's. v1 asks once the new status is written, so a
 * result changed to a single exit reads as a free pass too, and one that was an exit does not.
 */
export function firstMatchRemoval(
  view: OutcomeView,
  call?: { matchUpId?: string; matchUpStatus?: MatchUpStatusUnion },
): 'vacated' | 'reserved' | undefined {
  const { targets, existing } = view;
  if (targets.loserLink?.linkCondition !== FIRST_MATCHUP) return undefined;
  const source = indexed(view, call?.matchUpId);
  const loserSide = existing.winningSide === 1 ? 2 : 1;
  const loserDrawPosition = sideDrawPosition(view, loserSide);
  if (!source || !existing.winningSide || !loserDrawPosition) return undefined;
  const matchUpStatus = call?.matchUpStatus ?? TO_BE_PLAYED;
  const sourceMatchUps = teamLevelMatchUps(
    view.inContextDrawMatchUps
      ?.filter((matchUp) => matchUp.structureId === source.structureId)
      .map((matchUp) => (matchUp.matchUpId === source.matchUpId ? { ...matchUp, matchUpStatus } : matchUp)),
  );
  const { winnerHadMatchUpStatus: freePass } = includesMatchUpStatuses({
    drawPositionMatchUps: sourceMatchUps.filter((matchUp) => matchUp.drawPositions?.includes(loserDrawPosition)),
    loserDrawPosition,
    sourceMatchUps,
  });
  if (freePass) return undefined;
  const loserId = storedLoserId(view);
  const seat = targets.loserTargetSeat;
  if (loserId && seat?.participantId === loserId) return 'vacated';
  return seat?.bye && seat.byeFromPropagation ? 'reserved' : undefined;
}
