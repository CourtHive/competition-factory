import { removeLineUpSubstitutions } from '@Mutate/drawDefinitions/removeLineUpSubstitutions';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { assignDrawPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { relabelLoserExit } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { assignSeed } from '@Mutate/drawDefinitions/entryGovernor/seedAssignment';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getDrawPositionWinCount } from '@Query/matchUp/getDrawPositionWinCount';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { decorateResult } from '@Functions/global/decorateResult';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';
import { findStructure } from '@Acquire/findStructure';
import { numericSort } from '@Tools/sorting';

// constants and types
import { DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import type {
  MatchUpStatusUnion,
  DrawDefinition,
  Tournament,
  Structure,
  DrawLink,
  MatchUp,
  Event,
  Side,
} from '@Types/tournamentTypes';
import {
  DRAW_POSITION_OCCUPIED,
  INVALID_DRAW_POSITION,
  MISSING_DRAW_POSITION,
} from '@Constants/errorConditionConstants';

/*
  FIRST_MATCH_LOSER_CONSOLATION linkCondition... check whether it is a participant's first 
*/
type DirectLoserArgs = {
  loserMatchUpDrawPositionIndex?: number;
  inContextDrawMatchUps?: HydratedMatchUp[];
  sourceMatchUpStatus?: MatchUpStatusUnion;
  propagateRetirementAsExit?: boolean;
  projectedWinningSide?: number;
  propagateExitStatus?: boolean;
  loserMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  sharesWinnerTarget?: boolean;
  tournamentRecord?: Tournament;
  sourceWinningSide?: number;
  loserDrawPosition?: number;
  loserTargetLink: DrawLink;
  matchUpsMap?: MatchUpsMap;
  sourceMatchUpId?: string;
  dualMatchUp?: MatchUp;
  winningSide?: number;
  event?: Event;
};

export function directLoser(params: DirectLoserArgs): ResultType {
  const {
    propagateRetirementAsExit,
    loserMatchUpDrawPositionIndex,
    inContextDrawMatchUps,
    projectedWinningSide,
    propagateExitStatus,
    sourceMatchUpStatus,
    loserDrawPosition,
    tournamentRecord,
    sharesWinnerTarget,
    loserTargetLink,
    drawDefinition,
    loserMatchUp,
    dualMatchUp,
    matchUpsMap,
    event,
  } = params;

  const stack = 'directLoser';
  const loserLinkCondition = loserTargetLink.linkCondition;
  const targetMatchUpDrawPositions = loserMatchUp.drawPositions ?? [];

  const fedFMLC = loserLinkCondition === FIRST_MATCHUP && loserMatchUp.roundNumber === 2;
  const presentTargetDrawPositions: number[] = targetMatchUpDrawPositions.filter(Boolean);
  // a round-two FIRST_MATCHUP target holds its fed seat from generation; without one there is no seat to fill, and the
  // smallest of no positions would be Infinity
  if (fedFMLC && !presentTargetDrawPositions.length)
    return decorateResult({ result: { error: MISSING_DRAW_POSITION }, stack, context: { loserDrawPosition } });
  const fedDrawPositionFMLC = fedFMLC && Math.min(...presentTargetDrawPositions);

  // the target's sides, read structurally: index 0 is side 1, and a lone position's side is not its index
  // an absent slot index names no side: the seat is then the target's first available one (`placeLoser`)
  const targetSide = (sideNumber?: number) =>
    getSideDrawPosition({ matchUp: loserMatchUp, structureId: loserMatchUp.structureId, sideNumber, drawDefinition });
  const targetMatchUpDrawPosition =
    fedDrawPositionFMLC ||
    targetSide(loserMatchUpDrawPositionIndex === undefined ? undefined : loserMatchUpDrawPositionIndex + 1);

  const sourceStructureId = loserTargetLink.source.structureId;
  const { structure } = findStructure({
    structureId: sourceStructureId,
    drawDefinition,
  });
  // BYEs and WALKOVERs (and unscored DEFAULTED) are not counted as wins — see getDrawPositionWinCount,
  // shared with the read-only feed-eligibility integrity check so the two never diverge.
  //
  // The count is the ONLY reader of the source structure in context, and it is read for a
  // FIRST_MATCHUP link alone. The structure used to be hydrated for every loser link — measured
  // 2026-10-01 (`pipelineCost.test.ts`): 755 hydrations over 2,026 `setMatchUpStatus` calls, 3% of
  // everything the pipeline spent, most of them for links with no such condition.
  // a loser who is nobody (no drawPosition on the losing side) has no wins to count, and is not placed
  const loserDrawPositionWins = () =>
    !!loserDrawPosition &&
    getDrawPositionWinCount({
      sourceMatchUps: teamLevelMatchUps(
        getAllStructureMatchUps({
          afterRecoveryTimes: false,
          inContext: true,
          drawDefinition,
          structure,
          event,
        }).matchUps,
      ),
      drawPosition: loserDrawPosition,
    });
  const validForConsolation = loserLinkCondition === FIRST_MATCHUP && !loserDrawPositionWins();

  const { positionAssignments: sourcePositionAssignments } = structureAssignedDrawPositions({
    structureId: sourceStructureId,
    drawDefinition,
  });

  const relevantAssignment = sourcePositionAssignments?.find(
    (assignment) => assignment.drawPosition === loserDrawPosition,
  );
  const loserParticipantId = relevantAssignment?.participantId;
  const context = { loserParticipantId };

  const targetStructureId = loserTargetLink.target.structureId;
  const { positionAssignments: targetPositionAssignments } = structureAssignedDrawPositions({
    structureId: targetStructureId,
    drawDefinition,
  });

  const targetMatchUpPositionAssignments = targetPositionAssignments?.filter(({ drawPosition }) =>
    targetMatchUpDrawPositions.includes(drawPosition),
  );

  const loserAlreadyDirected = targetMatchUpPositionAssignments?.some(
    (assignment) => assignment.participantId && loserParticipantId && assignment.participantId === loserParticipantId,
  );

  // Which exits carry into the consolation.
  //
  // WALKOVER and DEFAULTED always do, when `propagateExitStatus` is on. RETIRED is a policy
  // decision — `propagateRetirementAsExit`, defaulting to FALSE: a retiree is out of a MATCH, not
  // out of the EVENT, unless the governing policy says so. A retirement is a completed match with a
  // score and a winner; a governing body whose rules end a retiree's participation sets the policy
  // true, and the opponent in the connected structure then receives a walkover.
  //
  // THIS IS THE GATE, and it is the only one. `progressExitStatus` also names RETIRED —
  // `(isExit(status) && status !== RETIRED && status) || WALKOVER` — but that runs AFTER the
  // decision to propagate has been taken, so it can only choose the LABEL the exit carries, never
  // suppress it. Measured: with RETIRED removed here, a retirement leaves the consolation matchUp
  // TO_BE_PLAYED in 6 of 6 loser-linked draw types; with it present under `propagateExitStatus`, the
  // consolation matchUp is written WALKOVER to the opponent before an opponent even exists.
  const propagatingExits = propagateRetirementAsExit ? [RETIRED, WALKOVER, DEFAULTED] : [WALKOVER, DEFAULTED];
  const validExitToPropagate = !!propagateExitStatus && propagatingExits.includes(sourceMatchUpStatus || '');

  if (loserAlreadyDirected) {
    // a RELABEL (the winner unchanged): carry an exit that is now one, or withdraw one that no longer is
    const relabel = relabelLoserExit({
      sourceMatchUpId: params.sourceMatchUpId,
      validExitToPropagate,
      sourceMatchUpStatus,
      propagateExitStatus,
      loserParticipantId,
      targetStructureId: loserTargetLink.target.structureId,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });
    if (relabel.error) return decorateResult({ result: relabel, stack });
    if (relabel.carry) return { ...SUCCESS, stack, context: { ...context, progressExitStatus: true } };
    return { ...SUCCESS, stack };
  }

  // A drawPosition is AVAILABLE to a directed loser when it holds nobody — or when it holds a BYE
  // that this cascade placed.
  //
  // A propagated BYE is a placeholder the cascade put there itself, and the arriving loser is what
  // it was holding the slot for. Counting it as filled made `placeLoser` fall through to
  // `DRAW_POSITION_OCCUPIED` — an error describing a participant conflict that does not exist.
  // Measured over the 600-seed sweep window: the fall-through is reached 56 times, always with
  // `DRAW_POSITION_OCCUPIED` and always with no unfilled position at all, and in **41 of those 56**
  // the target drawPosition holds a BYE marked `byeFromPropagation`. The remaining 15 hold a real
  // participant, where the refusal is truthful and is left alone.
  //
  // `assignDrawPosition` already clears a BYE before assigning (see the `containsBye` branch in
  // positionAssignment.ts), so the placement it was refusing is one it knows how to perform.
  //
  // STILL REACHED on legal play after #5154 (measured 2026-10-06, S2D item 6): it decides 700 placements across 56
  // test files and every census window, and without it sweep seed 6141627 (COMPASS 16/14, 6 legal steps) fails a
  // relabel with ERR_OCCUPIED_DRAW_POSITION over a changed draw. Pinned: `aLoserTakesAPropagatedByeSeat.test.ts`.
  //
  // `byeFromPropagation` is the authoritative marker, and consulting it is the point: it exists so
  // that removal does not have to infer "did the cascade place this BYE" from topology. An unmarked
  // BYE is NOT treated as available — it may be a structural BYE that legitimately owns the slot,
  // and overwriting it would be the over-clearing that marker was introduced to end.
  const availableTargetMatchUpDrawPositions = targetMatchUpPositionAssignments
    ?.filter((assignment) => {
      const inTarget = targetMatchUpDrawPositions.includes(assignment.drawPosition);
      const unfilled = !assignment.participantId && !assignment.bye && !assignment.qualifier;
      const holdsPropagatedBye = !!assignment.bye && !!assignment.byeFromPropagation;
      return inTarget && (unfilled || holdsPropagatedBye);
    })
    .map((assignment) => assignment.drawPosition)
    // a seat the target lists with no stored assignment is unfilled: the placement adds its assignment
    .concat(
      targetMatchUpDrawPositions.filter(
        (drawPosition: number | undefined) =>
          drawPosition && !targetPositionAssignments?.some((assignment) => assignment.drawPosition === drawPosition),
      ),
    );

  const targetDrawPositionIsUnfilled =
    !!targetMatchUpDrawPosition && availableTargetMatchUpDrawPositions?.includes(targetMatchUpDrawPosition);
  const isFeedRound = loserTargetLink.target.roundNumber > 1 && availableTargetMatchUpDrawPositions?.length;
  const isFirstRoundValidDrawPosition = loserTargetLink.target.roundNumber === 1 && targetDrawPositionIsUnfilled;

  const placementResult = placeLoser({
    fedDrawPositionFMLC,
    isFirstRoundValidDrawPosition,
    loserParticipantId,
    isFeedRound,
    availableTargetMatchUpDrawPositions,
    targetDrawPositionIsUnfilled,
    validForConsolation,
    targetMatchUpDrawPosition,
    targetStructureId,
    inContextDrawMatchUps,
    sourceMatchUpStatus,
    validExitToPropagate,
    propagateExitStatus,
    loserDrawPosition,
    loserTargetLink,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
  });
  if (placementResult.context) Object.assign(context, placementResult.context);
  if (placementResult.error) return decorateResult({ result: placementResult, stack });
  if ('earlyReturn' in placementResult && placementResult.earlyReturn) return placementResult.earlyReturn;

  propagateLoserSeed({
    loserParticipantId,
    targetStructureId,
    tournamentRecord,
    drawDefinition,
    loserMatchUp,
    structure,
  });

  propagateLoserLineUp({
    sharesWinnerTarget,
    projectedWinningSide,
    tournamentRecord,
    drawDefinition,
    loserMatchUp,
    dualMatchUp,
    matchUpsMap,
    stack,
    event,
  });

  return decorateResult({ result: { ...SUCCESS }, stack, context });
}

type PlaceLoserArgs = {
  availableTargetMatchUpDrawPositions?: number[];
  inContextDrawMatchUps?: HydratedMatchUp[];
  sourceMatchUpStatus?: MatchUpStatusUnion;
  isFirstRoundValidDrawPosition?: boolean;
  targetDrawPositionIsUnfilled?: boolean;
  targetMatchUpDrawPosition?: number;
  fedDrawPositionFMLC: number | false;
  validExitToPropagate?: boolean;
  propagateExitStatus?: boolean;
  isFeedRound?: number | boolean;
  validForConsolation: boolean;
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  loserParticipantId?: string;
  loserDrawPosition?: number;
  loserTargetLink: DrawLink;
  matchUpsMap?: MatchUpsMap;
  targetStructureId: string;
  event?: Event;
};

function placeLoser({
  fedDrawPositionFMLC,
  isFirstRoundValidDrawPosition,
  loserParticipantId,
  isFeedRound,
  availableTargetMatchUpDrawPositions,
  targetDrawPositionIsUnfilled,
  validForConsolation,
  targetMatchUpDrawPosition,
  targetStructureId,
  inContextDrawMatchUps,
  sourceMatchUpStatus,
  validExitToPropagate,
  propagateExitStatus,
  loserDrawPosition,
  loserTargetLink,
  tournamentRecord,
  drawDefinition,
  matchUpsMap,
  event,
}: PlaceLoserArgs) {
  // There is no loser to place, so placing one is a no-op — not a failure.
  //
  // This is the normal shape of a PENDING propagated exit: a WALKOVER or DEFAULTED recorded on a
  // matchUp whose other side is still an empty feed slot, awaiting whoever falls through from an
  // earlier round. Nothing can be fed into the consolation yet, and nothing should be —
  // `progressExitStatus` re-propagates once the slot fills. `directParticipants` already suppresses
  // WINNER advancement for the same reason (`winnerSlotEmpty`); this is the loser-side equivalent.
  //
  // Decided once, at the top, because the two exits below disagreed about it: `assignLoserToTarget`
  // returned MISSING_PARTICIPANT_ID while the terminal fall-through returned DRAW_POSITION_OCCUPIED
  // or INVALID_DRAW_POSITION. All three report a failure for correct behaviour, and all three do it
  // after `directParticipants` has written the source matchUp's status — an error over mutated
  // state, which is what the sweep reports as ERROR_IMPLIES_NO_MUTATION.
  if (!loserParticipantId) return { ...SUCCESS };

  const assignLoserToTarget = (drawPosition: number) => {
    const result = assignDrawPosition({
      drawPosition,
      participantId: loserParticipantId,
      structureId: targetStructureId,
      arrivesWithExit: !!(validExitToPropagate && propagateExitStatus),
      inContextDrawMatchUps,
      sourceMatchUpStatus,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });

    if (!result.error && validExitToPropagate && propagateExitStatus) {
      return { context: { progressExitStatus: true } };
    }

    return decorateResult({ result, stack: 'assignLoserDrawPosition' });
  };

  if (fedDrawPositionFMLC) {
    const innerStack = 'loserLinkFedFMLC';
    if (validForConsolation) {
      // the fed position is the target position here (`targetMatchUpDrawPosition`)
      return decorateResult({ result: assignLoserToTarget(fedDrawPositionFMLC), stack: innerStack });
    }
    /**
     * DECLARED as propagation-produced, because it is.
     *
     * This BYE is a placeholder the cascade puts in the fed slot when the link condition withholds
     * the current loser. `reconcileFedLoserEligibility` places the identical BYE for the identical
     * reason and has always passed this flag — and its comment asserts the slot reverts to "what
     * `directLoser` would have put there … a BYE marked as propagation-produced". That was not
     * true: this call passed no marker and no `loserMatchUp`, so `assignDrawPositionBye`'s
     * topology inference could not see it either and actively deleted the marker.
     *
     * The marker is what lets removal tell a cascade-placed BYE from a structural one — `directLoser`
     * itself reads it that way when deciding whether a slot is available to an arriving loser, and
     * `yieldSquattingPropagatedBye` reads it when deciding whether a BYE is holding a slot it never
     * earned. An unmarked BYE is treated as structural and is never reclaimed.
     */
    const byeResult = assignDrawPositionBye({
      drawPosition: fedDrawPositionFMLC,
      structureId: targetStructureId,
      byeFromPropagation: true,
      tournamentRecord,
      drawDefinition,
      event,
    });
    const placed = decorateResult({
      result: decorateResult({ result: byeResult, stack: 'assignLoserPositionBye' }),
      stack: innerStack,
    });
    if (placed.error) return placed;
    // THE LOSER WAS NOT PLACED — a BYE was. Nothing of theirs travels to the seat: not their seed,
    // and not their lineUp. Returned as an early return so the caller does not propagate either.
    // Measured 2026-10-01 on the TEAM arm of the exit-propagation matrix: the withheld loser's lineUp
    // landed on the consolation's BYE side, its lines hydrated with players on both sides, and the
    // driver scored them — BYE_WON on 42 of 60 FIRST_MATCH_LOSER_CONSOLATION cells.
    return { earlyReturn: placed };
  }

  // a valid first-round position is an unfilled target position, so there is one
  if (isFirstRoundValidDrawPosition && targetMatchUpDrawPosition) {
    return assignLoserToTarget(targetMatchUpDrawPosition);
  }

  // a feed round is one with available positions, so either way there are some
  if (availableTargetMatchUpDrawPositions && (isFeedRound || availableTargetMatchUpDrawPositions.length)) {
    availableTargetMatchUpDrawPositions.sort(numericSort);
    const fedDrawPosition = availableTargetMatchUpDrawPositions[0];
    const result = assignDrawPosition({
      participantId: loserParticipantId,
      structureId: targetStructureId,
      drawPosition: fedDrawPosition,
      arrivesWithExit: !!(validExitToPropagate && propagateExitStatus),
      inContextDrawMatchUps,
      sourceMatchUpStatus,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });
    if (result.error) return result;
    if (validExitToPropagate && propagateExitStatus) {
      return { earlyReturn: { stack: 'directLoser', context: { progressExitStatus: true, loserParticipantId } } };
    }
    return { ...SUCCESS };
  }

  const error = !targetDrawPositionIsUnfilled ? DRAW_POSITION_OCCUPIED : INVALID_DRAW_POSITION;
  return {
    context: { loserDrawPosition, loserTargetLink, targetDrawPositionIsUnfilled },
    error,
  };
}

function propagateLoserSeed({
  loserParticipantId,
  targetStructureId,
  tournamentRecord,
  drawDefinition,
  loserMatchUp,
  structure,
}: {
  loserParticipantId?: string;
  targetStructureId: string;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  loserMatchUp: MatchUp & { eventId?: string };
  structure?: Structure;
}) {
  if (!structure?.seedAssignments || structure.structureId === targetStructureId) return;

  const seedAssignment = structure.seedAssignments.find(({ participantId }) => participantId === loserParticipantId);
  const participantId = seedAssignment?.participantId;
  if (seedAssignment && participantId) {
    assignSeed({
      eventId: loserMatchUp?.eventId,
      structureId: targetStructureId,
      ...seedAssignment,
      tournamentRecord,
      drawDefinition,
      participantId,
    });
  }
}

export function propagateLoserLineUp({
  sharesWinnerTarget,
  projectedWinningSide,
  tournamentRecord,
  drawDefinition,
  loserMatchUp,
  dualMatchUp,
  matchUpsMap,
  stack,
  event,
}: {
  matchUpsMap?: Pick<MatchUpsMap, 'drawMatchUps'>;
  loserMatchUp: MatchUp & { eventId?: string };
  projectedWinningSide?: number;
  drawDefinition: DrawDefinition;
  sharesWinnerTarget?: boolean;
  tournamentRecord?: Tournament;
  dualMatchUp?: MatchUp;
  stack?: string;
  event?: Event;
}) {
  if (!dualMatchUp || !projectedWinningSide) return;

  const side = dualMatchUp.sides?.find((side: Side) => side.sideNumber === 3 - projectedWinningSide);
  if (!side?.lineUp) return;

  const { roundNumber, eventId } = loserMatchUp;
  const { roundPosition } = dualMatchUp;
  // IN A DECIDER THE LOSER SITS SECOND. The first-round reckoning below is a consolation feed's, where each source
  // matchUp owns one side; a final sends BOTH its sides to its Decider, and reckoned so its loser's line-up landed on
  // side 1, over the winner's (rendered, Team 3 stood on side 1 holding Team 8's line-up).
  // a first-round consolation side is reckoned from the dual's roundPosition: without one it is unknown
  if (roundNumber === 1 && !sharesWinnerTarget && typeof roundPosition !== 'number') return;
  // a first-round dual with no roundPosition got here only where the side is not reckoned from it (`sharesWinnerTarget`)
  const consolationSide = roundNumber === 1 && typeof roundPosition === 'number' ? 2 - (roundPosition % 2) : 1;
  const targetSideNumber = sharesWinnerTarget ? 2 : consolationSide;

  const targetMatchUp = matchUpsMap?.drawMatchUps?.find(
    ({ matchUpId }: MatchUp) => matchUpId === loserMatchUp.matchUpId,
  );

  if (!targetMatchUp) return;

  const updatedSides = [1, 2].map((sideNumber) => {
    const existingSide = targetMatchUp.sides?.find((s: Side) => s.sideNumber === sideNumber) ?? {};
    return { ...existingSide, sideNumber };
  });

  targetMatchUp.sides = updatedSides;
  const targetSide = targetMatchUp.sides.find((s: Side) => s.sideNumber === targetSideNumber);

  if (targetSide) {
    targetSide.lineUp = removeLineUpSubstitutions({ lineUp: side.lineUp });

    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      matchUp: targetMatchUp,
      context: stack,
      drawDefinition,
      eventId,
      event,
    });
  }
}
