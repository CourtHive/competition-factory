import { releaseAcrossWinnerLinks, releaseAdvancedDrawPositionAcrossLinks } from './releaseLinkedWinnerAdvancement';
import { clearResolvedSideExitProvenance, sideRecordOf } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { withdrawUndeliveredByeOrigins } from './withdrawUndeliveredByeOrigins';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { withdrawAwardsToEmptiedSeats } from './withdrawAwardsToEmptiedSeats';
import { removeOnwardLoserPlacements } from './removeOnwardLoserPlacements';
import { withdrawPendingCarrier } from './withdrawPendingCarrier';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { findStructure } from '@Acquire/findStructure';
import { clearDrawPosition } from './positionClear';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, DrawLink, Event, MatchUp, MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { ErrorType, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type { MatchUpsMap } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * Its own module so that a pending exit's carrier can be taken back (`withdrawPendingCarrier`, reached from
 * `removeSubsequentRoundsParticipant`) without importing `removeDirectedParticipants`, which imports that removal.
 */
export function removeDirectedLoser({
  sourceMatchUpStatus,
  loserParticipantId,
  tournamentRecord,
  loserTargetLink,
  sourceMatchUpId,
  drawDefinition,
  loserMatchUp,
  matchUpsMap,
  dualMatchUp,
  event,
}: {
  sourceMatchUpStatus?: MatchUpStatusUnion;
  loserMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  loserParticipantId?: string;
  loserTargetLink: DrawLink;
  matchUpsMap?: MatchUpsMap;
  sourceMatchUpId?: string;
  dualMatchUp?: MatchUp;
  event?: Event;
}): { error?: ErrorType; success?: boolean } {
  const stack = 'removeDirectedLoser';
  const structureId = loserTargetLink.target.structureId;
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return { error: STRUCTURE_NOT_FOUND };
  const { positionAssignments } = structureAssignedDrawPositions({ structure });
  // A LOSER WHO IS NOBODY HOLDS NO SEAT. A matchUp an exit decided towards an empty seat has no participant on its losing
  // side, and an undefined id matched every assignment holding none — each BYE and open seat of the target structure —
  // so their advancements were released and an empty seed slot dropped (census run 17 F3, COMPASS 32/30 seed 20733408,
  // policy off: `West|1|2`'s produced walkover converged, and the BYE that two BYEs had sent on to `South|3|1` was taken
  // back while both still stood).
  const isLoser = (assignment: { participantId?: string }) =>
    !!loserParticipantId && assignment.participantId === loserParticipantId;
  const relevantDrawPosition = positionAssignments?.find(isLoser)?.drawPosition;
  const clearedDrawPositions: number[] = [];
  positionAssignments?.forEach((assignment) => {
    if (isLoser(assignment)) {
      delete assignment.participantId;
      clearedDrawPositions.push(assignment.drawPosition);
    }
  });

  // Emptying the assignment above leaves the drawPosition behind in every target-structure matchUp
  // the participant had ADVANCED into, which blocks that slot against the next arrival. Its twin
  // `removeDirectedWinner` has always stripped — through `removeSubsequentRoundsParticipant`, which
  // also collapses status and codes — and only the loser direction did not. That asymmetry was the
  // largest single producer of the refusal cluster (72 of 87 stale slots measured over the 600-seed
  // sweep window).
  //
  // The loser direction takes the NARROW form deliberately: reusing
  // `removeSubsequentRoundsParticipant` here also rewrote matchUpStatus, winningSide and
  // reasons on the released matchUps, and that was measurably wider than the defect —
  // it flipped a recorded winningSide on a re-score and broke a BYE unwind. Releasing the slot is
  // the whole fix; see releaseAdvancedDrawPosition for the two scopes that keep it safe.
  //
  // Every position the loop above emptied is released, not just the first: the deletion is keyed on
  // participantId, and a participant fed back into a draw holds more than one.
  //
  // The participant is LEAVING, so an exit awarded to their seat is held open for whoever arrives next rather than kept
  // as a decided matchUp the release must not touch. Census w2 9100572 (MODIFIED_FEED_IN_CHAMPIONSHIP 16/16): the
  // loser had taken the walkover a carrier brought to `Consolation|3|2`; removed, the award stayed decided, their seat
  // was kept there, and the BYE for their vacated position was placed at that furthest advancement, in front of the
  // participant who should have arrived to take the walkover (BYE_ADVANCEMENT_MISSING).
  if (loserMatchUp?.roundNumber) {
    for (const drawPosition of clearedDrawPositions) {
      releaseAdvancedDrawPositionAcrossLinks({
        clearDrawPosition,
        fromRoundNumber: loserMatchUp.roundNumber,
        participantId: loserParticipantId,
        occupantLeaving: true,
        tournamentRecord,
        drawDefinition,
        drawPosition,
        matchUpsMap,
        structureId,
        event,
      });
    }
  }

  // A CLEARED LOSER SEAT LEAVES NO AWARD BEHIND. The release above never reads the seat's own matchUp (scope 1: the
  // round where the position first appears) nor one it reached past a BYE (scope 3), so a PRODUCED exit awarded to
  // this loser on arrival stayed won by the seat they have just left (census A1 cases 18, 20, 21, 27: CURTIS 32,
  // DOUBLE_ELIMINATION 8 and 16, FIRST_MATCH_LOSER_CONSOLATION 16; e.g. `Consolation 1|2|4` kept ws 1 over an empty dp 4
  // after `Main|2|5` was scored and cleared). "A produced exit awards no empty seat, on any path … it also holds when a
  // position is cleared out of a matchUp" (exit-propagation.md); the test is `positionClear`'s `awardStands`, so a
  // carried exit, and a produced one that came straight down its loser link, keep their award as direct entry writes it.
  // Asked after the release, so the reservation the pending exit holds for the next arrival stays where it was. Not
  // when the source becomes a double exit: its own cascade re-settles the seat (a BYE nobody can fill, or a produced
  // exit), and the BYE placement reads the award to take back what it advanced (MODIFIED_FEED_IN_CHAMPIONSHIP 32/29
  // 20655968, `aSeatThatBecomesAByeKeepsNothingItWasAwarded`: taken back here first, the BYE's opponent dp 23 was never
  // advanced past it).
  // An award taken back leaves a pending exit, and the carrier it sent on over its loser link comes back with it: a
  // carried single exit that is pending with its carrier present moves nothing until its empty seat is held. Left in the
  // loser target, the carrier stood there while the exit it carried could still converge with the next arrival (census
  // COMPASS 16/14 21034311 policy off: `West|2|1`'s winner was replaced by a carrier, the double walkover met nobody to
  // take back in `Southwest|1|1`, and the carrier stayed in a seat its feeder no longer sends anybody to).
  if (clearedDrawPositions.length && !isDoubleExit(sourceMatchUpStatus)) {
    const withdrawn = withdrawAwardsToEmptiedSeats({
      positionAssignments: positionAssignments ?? [],
      clearedDrawPositions,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      structureId,
      event,
    });
    const resolvedMap = withdrawn.length ? (matchUpsMap ?? getMatchUpsMap({ drawDefinition })) : undefined;
    if (resolvedMap) {
      for (const matchUp of withdrawn) {
        withdrawPendingCarrier({
          removeLoser: removeDirectedLoser,
          matchUpsMap: resolvedMap,
          tournamentRecord,
          drawDefinition,
          matchUp,
          event,
        });
      }
    }
  }

  // A BYE matchUp whose participant seat was just emptied has delivered nothing, so the BYE origin it gave the side it
  // feeds goes too (census A1 G1b, `aByeOriginGoesWhenItsFeederSeatEmpties`)
  withdrawUndeliveredByeOrigins({
    positionAssignments: positionAssignments ?? [],
    clearedDrawPositions,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    structureId,
    event,
  });

  // A seat that keeps its BYE advancement releases no round above, so nothing asked the links out of this
  // structure: a loser removed from a Backdraw they had BYE-advanced through stayed in the grand final (mode D).
  const [clearedDrawPosition] = clearedDrawPositions;
  if (clearedDrawPosition && loserParticipantId) {
    releaseAcrossWinnerLinks({
      clearDrawPosition,
      drawPosition: clearedDrawPosition,
      participantId: loserParticipantId,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      structureId,
      event,
    });
  }

  // The removal above is ONE link deep. Where the target structure itself feeds a further structure
  // — COMPASS and OLYMPIC, and no other sweep draw type — the participant has already been directed
  // onward from it, and that placement is orphaned the moment they leave. Scoped to placements that
  // are INERT for them; see removeOnwardLoserPlacements for why a blanket cascade is not safe.
  // a seat is only cleared for a loser who is somebody (`isLoser`)
  if (clearedDrawPositions.length && loserParticipantId) {
    removeOnwardLoserPlacements({
      participantId: loserParticipantId,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      structureId,
    });
  }

  if (sourceMatchUpId && sourceMatchUpStatus) {
    //It could be that the loser match up was already a double walkover with one propagated
    //exit with a player and the other participant as a produced exit from a parent double WO.
    //We then want to remove the specific WO reason for the participant as the participant
    //has been removed from the draw positions and this is now a straight double WO.
    const targetMatchUp = matchUpsMap?.drawMatchUps?.find(
      ({ matchUpId }: MatchUp) => matchUpId === loserMatchUp.matchUpId,
    );
    const record = sideRecordOf(targetMatchUp);
    // Provenance stamped for the exit being removed is stale — but only once the status itself has
    // resolved. While the matchUp is still an exit the provenance still describes it, and clearing it
    // would leave an exit with no marker at all.
    clearResolvedSideExitProvenance(targetMatchUp);
    // the loser target's side record is rewritten here and by nothing else in this removal: announced when it changed
    if (targetMatchUp && record !== sideRecordOf(targetMatchUp))
      modifyMatchUpNotice({
        tournamentId: tournamentRecord?.tournamentId,
        context: 'removeDirectedLoser',
        matchUp: targetMatchUp,
        eventId: event?.eventId,
        drawDefinition,
        event,
      });
  }

  // remove participant from seedAssignments
  structure.seedAssignments = (structure.seedAssignments ?? []).filter((assignment) => !isLoser(assignment));

  if (dualMatchUp) {
    // remove propagated lineUp
    const drawPositionSideIndex = loserMatchUp.sides?.reduce(
      (sideIndex: number | undefined, side: HydratedSide, i: number) =>
        side.drawPosition === relevantDrawPosition ? i : sideIndex,
      undefined,
    );
    const targetMatchUp = matchUpsMap?.drawMatchUps?.find(
      ({ matchUpId }: MatchUp) => matchUpId === loserMatchUp.matchUpId,
    );
    const targetSide = drawPositionSideIndex === undefined ? undefined : targetMatchUp?.sides?.[drawPositionSideIndex];

    if (targetMatchUp && targetSide) {
      delete targetSide.lineUp;

      modifyMatchUpNotice({
        tournamentId: tournamentRecord?.tournamentId,
        eventId: event?.eventId,
        event,
        matchUp: targetMatchUp,
        context: stack,
        drawDefinition,
      });
    }
  }

  return { ...SUCCESS };
}
