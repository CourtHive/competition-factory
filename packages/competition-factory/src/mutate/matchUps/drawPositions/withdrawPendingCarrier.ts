import { applyWithdrawnExits } from '@Mutate/matchUps/matchUpStatus/applyWithdrawnExits';
import { restoreUnplayedDualSides } from '@Mutate/matchUps/score/clearResult';
import { getPositionAssignments, structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { storedSideReceipts } from '@Query/matchUps/structuralIndex';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { findStructure } from '@Acquire/findStructure';
import { isExit } from '@Validators/isExit';
import { seatedIn } from './awardStands';
import {
  deriveExitStateFromProvenance,
  withdrawProducedExits,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';

// constants
import { TEAM } from '@Constants/matchUpTypes';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

// types
import type { removeDirectedLoser } from '@Mutate/matchUps/drawPositions/removeDirectedLoser';
import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';
import type { MatchUpsMap } from '@Types/factoryTypes';

/**
 * A CARRIER GOES ON ONLY WHEN THEIR EXIT IS DECIDED, AND COMES BACK WHEN IT IS NOT.
 *
 * A single exit waits, pending, until somebody arrives opposite it; the arrival decides it, and only then does its
 * carrier go on over the matchUp's loser link (`settleForwardConsequences`' owed loser). An undo that takes the
 * arrival back out of the matchUp leaves the exit pending again, so the carrier it sent on is taken back out of the
 * loser target: what the arrival decided goes with the arrival. Left there, the carrier stood both in the pending
 * exit and in the matchUp it had been sent to (census A1, COMPASS 16/14 21027146 policy off: `West|2|1` and
 * `Southwest|1|1`, `aStandingResultKeepsWhatItSentOverItsLoserLink`).
 *
 * The exit they carried there goes with them: the entry this matchUp's loser link wrote is withdrawn, and the loser
 * target is re-derived from what remains, or is undecided again when nothing does.
 *
 * Asked of the stored matchUp once its award is gone. A matchUp that is not a pending single exit, or whose remaining
 * participant was never sent across its loser link, is left as it is. The removal is passed in (`removeLoser`): the
 * removal itself takes back awards, and asks this of each, so an import here would be a cycle.
 */
export function withdrawPendingCarrier({
  tournamentRecord,
  removeLoser,
  drawDefinition,
  matchUpsMap,
  matchUp,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  removeLoser: typeof removeDirectedLoser;
  matchUpsMap: MatchUpsMap;
  matchUp: MatchUp;
  event?: Event;
}): void {
  if (matchUp.winningSide || !isExit(matchUp.matchUpStatus)) return;
  const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
  const targets = positionTargets({ matchUpId: matchUp.matchUpId, inContextDrawMatchUps, drawDefinition });
  const loserMatchUp = targets.targetMatchUps?.loserMatchUp;
  const loserTargetLink = targets.targetLinks?.loserTargetLink;
  if (!loserMatchUp || !loserTargetLink) return;
  const carriers = (targets.matchUp?.sides ?? []).map((side) => side?.participantId).filter(Boolean);
  if (carriers.length !== 1) return;
  const [carrierId] = carriers;
  const { structure } = findStructure({ drawDefinition, structureId: loserTargetLink.target.structureId });
  const { positionAssignments } = structureAssignedDrawPositions({ structure });
  if (!positionAssignments?.some((assignment) => assignment.participantId === carrierId)) return;
  const target = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === loserMatchUp.matchUpId);
  // what the carried exit decided there goes first, as an undone result's produced exits go before its loser
  // (`removeDirectedParticipants`): a convergence the carry made in the loser target dissolves back to the exit that
  // stood there (census COMPASS 21132874 policy off: `Southwest|1|1` stayed a DOUBLE_WALKOVER after its second
  // carrier was taken back). Only the loser target structure's: the receipt the matchUp's withdrawn award left in its
  // winner target goes with the winner's removal, and withdrawing it here reset that matchUp, the produced exit standing
  // opposite included (COMPASS 32/27 policy off: `West|3|1` lost `West|2|2`'s produced exit and became a double
  // walkover). The whole structure, not the seat's matchUp alone: a carry past a BYE there stamps the same source on
  // the matchUp beyond it (census COMPASS 21060039: `Southwest|2|1` kept `West|2|4`'s walkover once its carrier left)
  const withdrawnExits = withdrawProducedExits({
    mappedMatchUps: matchUpsMap.mappedMatchUps,
    sourceMatchUpId: matchUp.matchUpId,
    firstStructureIds: [loserTargetLink.target.structureId],
    drawDefinition,
  });
  applyWithdrawnExits({ withdrawnExits, tournamentRecord, drawDefinition, matchUpsMap, event });
  removeLoser({
    sourceMatchUpStatus: matchUp.matchUpStatus,
    sourceMatchUpId: matchUp.matchUpId,
    loserParticipantId: carrierId,
    tournamentRecord,
    loserTargetLink,
    drawDefinition,
    loserMatchUp,
    matchUpsMap,
    event,
  });
  // The withdrawal can cross several loser links. After all assignments
  // have gone, leave each undecided dual as its remaining teams found it.
  if (matchUp.matchUpType === TEAM) {
    for (const { structureId, matchUpId } of withdrawnExits) {
      const dual = matchUpsMap.drawMatchUps.find((m) => m.matchUpId === matchUpId);
      if (!dual?.sides || dual.matchUpStatus !== TO_BE_PLAYED) continue;
      const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId });
      const occupied = positionAssignments?.some(
        (a) => a.participantId && dual.drawPositions?.includes(a.drawPosition),
      );
      restoreUnplayedDualSides(dual, !!occupied);
    }
  }
  if (!target || !isExit(target.matchUpStatus)) return;
  const structureId = loserTargetLink.target.structureId;
  const derived = deriveExitStateFromProvenance(
    storedSideReceipts(target, structureId, drawDefinition),
    seatedIn({ drawDefinition, structureId, matchUp: target }),
  );
  if (derived && derived.matchUpStatus === target.matchUpStatus && derived.winningSide === target.winningSide) return;
  target.matchUpStatus = derived?.matchUpStatus ?? TO_BE_PLAYED;
  if (derived?.winningSide) target.winningSide = derived.winningSide;
  else delete target.winningSide;
  if (!derived) delete target.sideStatusCodes;
  modifyMatchUpNotice({
    tournamentId: tournamentRecord?.tournamentId,
    context: 'withdrawPendingCarrier',
    eventId: event?.eventId,
    matchUp: target,
    drawDefinition,
    event,
  });
}
