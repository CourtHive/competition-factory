import { includesMatchUpStatuses } from '@Mutate/drawDefinitions/matchUpGovernor/includesMatchUpStatuses';
import { releaseDepartedTeamLineUps } from '@Mutate/matchUps/lineUps/releaseDepartedTeamLineUps';
import { withdrawProducedExits } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { applyWithdrawnExits } from '@Mutate/matchUps/matchUpStatus/applyWithdrawnExits';
import { removeSubsequentRoundsParticipant } from './removeSubsequentRoundsParticipant';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { updateTieMatchUpScore } from '@Mutate/matchUps/score/updateTieMatchUpScore';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { withdrawAwardsToEmptiedSeats } from './withdrawAwardsToEmptiedSeats';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getInitialRoundNumber } from '@Query/matchUps/getInitialRoundNumber';
import { releaseAcrossWinnerLinks } from './releaseLinkedWinnerAdvancement';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { decorateResult } from '@Functions/global/decorateResult';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { removeDirectedLoser } from './removeDirectedLoser';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { findStructure } from '@Acquire/findStructure';
import { clearDrawPosition } from './positionClear';
import { isExit } from '@Validators/isExit';

// constants and types
import { ErrorType, MISSING_DRAW_POSITIONS, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { PositionTargets } from '@Query/matchUp/positionTargets';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { MatchUpsMap } from '@Types/factoryTypes';
import { HydratedMatchUp } from '@Types/hydrated';
import {
  MatchUpStatusUnion,
  DrawDefinition,
  Tournament,
  Structure,
  DrawLink,
  MatchUp,
  Event,
} from '@Types/tournamentTypes';

/**
 * The refusal below as a question: a matchUp (a line's dual: `targetData.matchUp`) holding no drawPositions, not ad
 * hoc. `setMatchUpState` asks it before the dual's writes, so the error leaves the record unchanged, and the outcome
 * view asks it of a call (outcome-pipeline.md § 2 row 24's removal clause).
 */
export function removalMissingDrawPositions({
  structure,
  targetData,
}: {
  structure?: Parameters<typeof isAdHoc>[0]['structure'];
  targetData?: { matchUp?: { drawPositions?: (number | undefined)[] } };
}): boolean {
  return !isAdHoc({ structure }) && !targetData?.matchUp?.drawPositions;
}

/** the outcome call's parameters once its matchUp, structure and targets are resolved (`setMatchUpState`) */
export type RemoveDirectedParticipantsArgs = Parameters<typeof modifyMatchUpScore>[0] & {
  inContextDrawMatchUps?: HydratedMatchUp[];
  dualWinningSideChange?: boolean;
  drawDefinition: DrawDefinition;
  dualMatchUp?: HydratedMatchUp;
  keepsDualDecision?: boolean;
  targetData?: PositionTargets;
  matchUpsMap?: MatchUpsMap;
  matchUpTieId?: string;
  structure?: Structure;
};

export function removeDirectedParticipants(params: RemoveDirectedParticipantsArgs): {
  tieMatchUpResult?: any;
  error?: ErrorType;
  success?: boolean;
} {
  const { dualWinningSideChange, tournamentRecord, drawDefinition, matchUpStatus, targetData, structure, event } =
    params;
  const isCollectionMatchUp = Boolean(params.matchUp.collectionId);
  if (removalMissingDrawPositions({ structure, targetData })) return { error: MISSING_DRAW_POSITIONS };

  const result = modifyMatchUpScore({
    ...params,
    matchUpStatus: matchUpStatus || TO_BE_PLAYED,
    // named, so a failure here can be injected and traced; the spread carried whatever context the
    // caller had, which for a winner change was none
    context: 'removeDirectedParticipants',
    removeWinningSide: true,
  });
  if (result.error) return result;

  let tieMatchUpResult;
  if (isCollectionMatchUp) {
    const { matchUpTieId, matchUpsMap } = params;
    tieMatchUpResult = updateTieMatchUpScore({
      keepsDecision: params.keepsDualDecision,
      clearsLine: isClearOutcome(params),
      appliedPolicies: params.appliedPolicies,
      // a line is reached with its dual's id (`setMatchUpState`'s tie context)
      matchUpId: matchUpTieId!,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });
    // the dual's retally can fail; the removal is then that failure, and nothing further is withdrawn
    if (tieMatchUpResult.error) return tieMatchUpResult;
    if (!dualWinningSideChange && !tieMatchUpResult.removeWinningSide) return { ...SUCCESS };
  }

  if (isAdHoc({ structure })) return { ...SUCCESS };
  const withdrawn = withdrawDirectedPositions(params);
  if (withdrawn.error) return withdrawn;
  const annotate = tieMatchUpResult && { tieMatchUpResult };
  return { ...SUCCESS, ...annotate };
}

/** Release the placements of the winner held on the hydrated source before its score changed. */
export function withdrawDirectedPositions(params: RemoveDirectedParticipantsArgs) {
  const {
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    matchUpStatus,
    matchUpsMap,
    matchUpId,
    structure,
    event,
  } = params;
  // the call's targets: `setMatchUpState` resolves them before any route is taken, and a removal with none was
  // refused (`removalMissingDrawPositions`); a caller's narrower parameter type does not list them
  const targetData = params.targetData!;
  const { winningSide } = targetData.matchUp ?? {};
  const {
    targetLinks: { loserTargetLink, winnerTargetLink, byeTargetLink },
    targetMatchUps: { loserMatchUp, winnerMatchUp, byeMatchUp },
  } = targetData;

  const { matchUps: sourceMatchUps } = getAllStructureMatchUps({
    afterRecoveryTimes: false,
    inContext: true,
    drawDefinition,
    matchUpsMap,
    structure,
  });

  const { positionAssignments } = structureAssignedDrawPositions({ structure });

  // Bound by side, never by index: with one position present the array is compacted (`getSideDrawPosition`).
  const sidePosition = (sideNumber?: number) =>
    getSideDrawPosition({
      drawDefinition,
      structureId: structure?.structureId,
      matchUp: targetData.matchUp,
      sideNumber,
    });
  const winningDrawPosition = sidePosition(winningSide);
  const loserDrawPosition = sidePosition(winningSide ? 3 - winningSide : undefined);

  // use reduce for single pass resolution of both
  const { winnerParticipantId, loserParticipantId } =
    positionAssignments?.reduce(
      (assignments: any, assignment) => {
        if (assignment.drawPosition === loserDrawPosition) assignments.loserParticipantId = assignment.participantId;
        if (assignment.drawPosition === winningDrawPosition) assignments.winnerParticipantId = assignment.participantId;
        return assignments;
      },
      { winnerParticipantId: undefined, loserParticipantId: undefined },
    ) ?? {};

  const drawPositionMatchUps = sourceMatchUps.filter((matchUp) => includesDrawPosition(matchUp, loserDrawPosition));

  // Take back the exits THIS matchUp produced — BEFORE the link-directed removals below.
  //
  // The removals below are link-directed: they walk loserTargetLink/winnerTargetLink and undo one
  // hop. A propagated exit is not confined to one hop — `progressExitStatus` re-propagates through
  // a BYE onto wherever the participant landed, and a produced exit can itself produce another
  // downstream — so the withdrawal is keyed on `sideExitProvenance.sourceMatchUpId` and iterates,
  // rather than re-walking the links. See withdrawProducedExits for why identity rather than status
  // is the discriminator.
  //
  // ORDER: this runs FIRST, and that was measured. `removeDirectedLoser` calls
  // `removeOnwardLoserPlacements`, which only releases a placement that is INERT for its
  // participant — and a placement sitting under a still-standing produced exit does not look inert.
  // Withdrawing afterwards left the onward placement behind: seed 9000418 (COMPASS 32/30), three
  // steps, a walkover re-scored to a DEFAULTED with the winning side flipped. The old loser stayed
  // in the South structure, so the NEW loser of the West matchUp had nowhere to be directed and the
  // draw reported DROPPED_PROGRESSION. Reverting the derived state first makes those placements
  // inert, which is what `removeOnwardLoserPlacements` is already looking for.
  const withdrawnExits = withdrawProducedExits({
    mappedMatchUps: matchUpsMap?.mappedMatchUps,
    // A deciding line can reverse its dual. The dual produced the exit and owns its onward award.
    sourceMatchUpId: params.matchUpTieId ?? matchUpId,
    drawDefinition,
  });
  applyWithdrawnExits({ withdrawnExits, tournamentRecord, drawDefinition, matchUpsMap, event });

  if (winnerMatchUp) {
    removeDirectedWinner({
      sourceMatchUpStatus: matchUpStatus,
      sourceMatchUpId: matchUpId,
      inContextDrawMatchUps,
      winningDrawPosition,
      winnerParticipantId,
      tournamentRecord,
      winnerTargetLink,
      drawDefinition,
      winnerMatchUp,
      matchUpsMap,
    });
  }

  if (loserMatchUp) {
    const { winnerHadMatchUpStatus: winnerHadBye } = includesMatchUpStatuses({
      drawPositionMatchUps: teamLevelMatchUps(drawPositionMatchUps),
      sourceMatchUps: teamLevelMatchUps(sourceMatchUps),
      loserDrawPosition,
    });

    // a loser target is only resolved through its loser link (`positionTargets`)
    const loserLink = loserTargetLink!;
    const loserLinkCondition = loserLink.linkCondition;
    const firstMatchUpLoss = loserLinkCondition === FIRST_MATCHUP;

    if (winnerHadBye && firstMatchUpLoss) {
      // The fed drawPosition is always the lowest number; a matchUp in context lists its drawPositions
      const drawPosition = Math.min(...loserMatchUp.drawPositions!);
      removeDirectedBye({
        targetLink: loserLink,
        inContextDrawMatchUps,
        drawDefinition,
        drawPosition,
        matchUpsMap,
        event,
      });
    }

    const removeLoserResult = removeDirectedLoser({
      sourceMatchUpStatus: matchUpStatus,
      sourceMatchUpId: matchUpId,
      loserTargetLink: loserLink,
      loserParticipantId,
      tournamentRecord,
      drawDefinition,
      loserMatchUp,
      matchUpsMap,
      event,
    });
    if (removeLoserResult.error) return removeLoserResult;
  }

  if (byeMatchUp) {
    // check whether byeMatchUp includes an active drawPosition
    // a matchUp in context lists its drawPositions, and a BYE target is only resolved through its link
    const drawPosition = Math.min(...byeMatchUp.drawPositions!);
    removeDirectedBye({
      sourceMatchUpId: matchUpId,
      targetLink: byeTargetLink!,
      inContextDrawMatchUps,
      drawDefinition,
      drawPosition,
      matchUpsMap,
      event,
    });
  }

  return { ...SUCCESS };
}
type RemvoveDirectedWinnerArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  winnerMatchUp: HydratedMatchUp;
  tournamentRecord?: Tournament;
  winnerParticipantId?: string;
  drawDefinition: DrawDefinition;
  sourceMatchUpStatus?: MatchUpStatusUnion;
  winningDrawPosition?: number;
  winnerTargetLink?: DrawLink;
  matchUpsMap?: MatchUpsMap;
  sourceMatchUpId?: string;
  event?: Event;
};
export function removeDirectedWinner({
  inContextDrawMatchUps,
  winningDrawPosition,
  sourceMatchUpStatus,
  winnerParticipantId,
  tournamentRecord,
  winnerTargetLink,
  sourceMatchUpId,
  drawDefinition,
  winnerMatchUp,
  matchUpsMap,
  event,
}: RemvoveDirectedWinnerArgs) {
  const { structureId, roundNumber } = winnerMatchUp;
  const stack = 'removeDirectedWinner';

  /**
   * The drawPosition to take back out of the winnerMatchUp's structure, in THAT structure's numbering.
   *
   * `winningDrawPosition` is the winner's position in the SOURCE structure. Within a structure that is
   * the right number; across a link it names whoever holds that number in the target, which is
   * somebody else. It was used for both, so undoing a cross-structure winner removed a position that
   * was not theirs and left theirs behind — and the next winner was refused
   * `ERR_EXISTING_POSITION_ASSIGNMENT` after the source result had been written.
   *
   * DOUBLE_ELIMINATION is where it bites, because its Backdraw numbers from 1 like Main does: census
   * seed 9000402 flipped the Backdraw final from the finalist at Backdraw 3 to the one at Backdraw 1,
   * the removal looked for 3 in the Main final, and the old winner stayed there at Main 8. See
   * `crossStructureWinnerPositions.test.ts`.
   */
  let targetDrawPosition: number | undefined = winningDrawPosition;

  if (winnerTargetLink) {
    const structureId = winnerTargetLink.target.structureId;
    const { structure } = findStructure({ drawDefinition, structureId });
    if (!structure) return { error: STRUCTURE_NOT_FOUND };
    const { positionAssignments } = structureAssignedDrawPositions({
      structure,
    });

    // remove participant from seedAssignments
    structure.seedAssignments = (structure.seedAssignments ?? []).filter(
      (assignment) => assignment.participantId !== winnerParticipantId,
    );

    const relevantAssignment = positionAssignments?.find(
      (assignment) => assignment.participantId === winnerParticipantId,
    );
    const winnerDrawPosition = relevantAssignment?.drawPosition;
    targetDrawPosition = winnerDrawPosition;

    const { matchUps } = getAllStructureMatchUps({
      drawDefinition,
      structure,
      event,
    });
    // The assignment goes only where the link is what put the participant in this structure: their position first
    // appears in the link's target round (DOUBLE_ELIMINATION's Decider, qualifiers into Main). A participant fed BACK
    // into a structure they already stand in (the Backdraw champion re-entering the Main final on their own Main
    // drawPosition) keeps their seat.
    //
    // This counted the position's instances across the structure's matchUps and read "one instance" as link-only. By
    // the time this runs for a cross-link target, `releaseLinkedWinnerAdvancement` can already have taken the
    // position back out of the target round, and the one instance left was the participant's own first-round seat:
    // undoing a Backdraw double exit emptied Main drawPosition 5 under a COMPLETED Main|1|3 (census w2 9100389).
    const { initialRoundNumber } = getInitialRoundNumber({ drawPosition: winnerDrawPosition as number, matchUps });
    const placedByLink = winnerDrawPosition !== undefined && initialRoundNumber === winnerTargetLink.target.roundNumber;

    if (placedByLink) {
      positionAssignments?.forEach((assignment) => {
        if (assignment.participantId === winnerParticipantId) {
          delete assignment.participantId;
        }
      });
      // The slot stays in this structure. Its team leaves every dual that still holds
      // that position, including any reached through a BYE.
      if (winnerParticipantId) {
        releaseDepartedTeamLineUps({
          drawPositions: [winnerDrawPosition],
          context: stack,
          tournamentRecord,
          drawDefinition,
          matchUpsMap,
          structureId,
          event,
        });
      }
      // The linked position first appears here, so removeSubsequentRoundsParticipant
      // skips it. A waiting exit awarded to its occupant must wait again.
      if (winnerMatchUp.winningSide && isExit(winnerMatchUp.matchUpStatus)) {
        withdrawAwardsToEmptiedSeats({
          positionAssignments: positionAssignments ?? [],
          clearedDrawPositions: [winnerDrawPosition],
          removeLoser: removeDirectedLoser,
          tournamentRecord,
          drawDefinition,
          matchUpsMap,
          structureId,
          event,
        });
      }
      if (winnerParticipantId) {
        // they have left the target structure, so what its own WINNER links carried for them through a BYE comes back
        // too: a PAGE_PLAYOFF's Eliminator winner beside a BYE in Qualifier 2 was sent on to the Final, and a corrected
        // Eliminator result left them there (found by randomized testing)
        releaseAcrossWinnerLinks({
          participantId: winnerParticipantId,
          drawPosition: winnerDrawPosition,
          clearDrawPosition,
          tournamentRecord,
          drawDefinition,
          matchUpsMap,
          structureId,
          event,
        });
      }
    } else {
      // a TEAM structure's lines carry no drawPositions
      const drawPositionMatchUps = matchUps.filter((matchUp) => includesDrawPosition(matchUp, winnerDrawPosition));
      pushGlobalLog({
        method: 'removeDirectedParticipants',
        retained: 'position assignment kept: the participant stands in this structure before the link target round',
        drawPositionMatchUps,
        winnerTargetLink,
      });
    }

    const targetMatchUp = matchUpsMap?.drawMatchUps?.find(({ matchUpId }) => matchUpId === winnerMatchUp.matchUpId);

    targetMatchUp &&
      modifyMatchUpNotice({
        tournamentId: tournamentRecord?.tournamentId,
        eventId: event?.eventId,
        event,
        matchUp: targetMatchUp,
        context: stack,
        drawDefinition,
      });
  }

  // Remove participant's drawPosition from current and subsequent round matchUps
  roundNumber &&
    targetDrawPosition &&
    removeSubsequentRoundsParticipant({
      targetDrawPosition,
      inContextDrawMatchUps,
      sourceMatchUpStatus,
      tournamentRecord,
      sourceMatchUpId,
      drawDefinition,
      matchUpsMap,
      roundNumber,
      structureId,
    });

  return { ...SUCCESS };
}

type RemoveDirectedByeArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  sourceMatchUpId?: string;
  drawPosition: number;
  targetLink: DrawLink;
  event?: Event;
};
export function removeDirectedBye({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  drawPosition,
  matchUpsMap,
  targetLink,
  event,
}: RemoveDirectedByeArgs) {
  const structureId = targetLink.target.structureId;
  const stack = 'removeDirectedBye';

  pushGlobalLog({
    color: 'brightyellow',
    method: stack,
    drawPosition,
  });

  const result = clearDrawPosition({
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    drawPosition,
    matchUpsMap,
    structureId,
    event,
  });

  return decorateResult({ result, stack });
}

// Preserve includes(undefined), including an unfilled slot, without claiming the position is a number.
function includesDrawPosition(matchUp: MatchUp, drawPosition?: number): boolean | undefined {
  const positions: readonly (number | undefined)[] | undefined = matchUp.drawPositions;
  return positions?.includes(drawPosition);
}
