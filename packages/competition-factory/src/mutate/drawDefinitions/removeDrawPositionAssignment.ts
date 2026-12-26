import { plannedExitWrite } from '@Mutate/matchUps/matchUpStatus/plannedExitWrite';
import { conditionallyDisableLinkPositioning } from './positionGovernor/conditionallyDisableLinkPositioning';
import { byeBesideByeRefusal } from '@Query/drawDefinition/positionActions/byeBesideByeAcrossWinnerLink';
import { clearDrawPosition, collectReducedExits } from '@Mutate/matchUps/drawPositions/positionClear';
import { carryEmptiedSeatsPastByes } from '@Mutate/matchUps/drawPositions/carryEmptiedSeatsPastByes';
import { reconcileCarriesPastByes } from '@Mutate/matchUps/matchUpStatus/reconcileCarriesPastByes';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { crossByeAdvancementsAcrossLinks } from './positionGovernor/crossLinksThroughByes';
import { addPositionActionTelemetry } from './positionGovernor/addPositionActionTelemetry';
import { isEmptySeat, seatRemovalRefusal } from '@Query/drawDefinition/seatRemovalRefusal';
import { placementStructureId } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { dropWithdrawnExitReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { sendAwardedLosers, waitingExitIds } from './positionGovernor/sendAwardedLosers';
import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';
import { isStructureDrawPosition } from '@Query/structure/isStructureDrawPosition';
import { luckyDrawByeLimitReached } from '@Query/drawDefinition/isLuckyBasedDraw';
import { findTournamentParticipant } from '@Acquire/findTournamentParticipant';
import { groupEntryDestructionError } from '@Mutate/entries/destroyGroupEntry';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { composeDrawMutation } from '@Mutate/drawDefinitions/composeThenWrite';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { heldByeSeatRefusal } from '@Query/drawDefinition/heldByeSeatRefusal';
import { modifyEntriesStatus } from '@Mutate/entries/modifyEntriesStatus';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { getMalformedRoundLink } from '@Query/drawDefinition/linkGetter';
import { destroyPairEntry } from '@Mutate/entries/destroyPairEntry';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { findStructure } from '@Acquire/findStructure';
import {
  arrivedRemovalRefusal,
  reservedSeatRefusal,
  standingByeRefusal,
  declineSource,
} from '@Query/drawDefinition/positionActionRefusal';

// constants and types
import { DrawDefinition, EntryStatusUnion, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import type { ClearDrawPositionArgs } from '@Mutate/matchUps/drawPositions/positionClear';
import { ALTERNATE, WITHDRAWN } from '@Constants/entryStatusConstants';
import { PAIR } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  INVALID_DRAW_POSITION,
  LUCKY_DRAW_BYE_LIMIT,
  MISSING_DRAW_POSITION,
  ErrorType,
} from '@Constants/errorConditionConstants';

/**
 * Removes the participant (or BYE) at a drawPosition, optionally withdrawing the entry and replacing it with a BYE.
 *
 * COMPOSE, THEN WRITE: the removal clears the seat, rewrites entries, places a BYE and carries emptied seats past
 * BYEs in turn, and the later steps can refuse. So it is composed on a working copy first and written only if it
 * composed (`composeDrawMutation`): every refusal leaves the stored record as it was.
 */
export type RemoveDrawPositionAssignmentArgs = ClearDrawPositionArgs & {
  /** the entry status given the removed participant: ALTERNATE or WITHDRAWN also changes the entry */
  entryStatus?: EntryStatusUnion;
  preserveScheduling?: boolean;
  replaceWithBye?: boolean;
  destroyPair?: boolean;
  drawId?: string;
};

/** a round robin group's seat is removed through the group's container, as it is placed (`placementStructureId`) */
function throughContainer(requested: RemoveDrawPositionAssignmentArgs): RemoveDrawPositionAssignmentArgs {
  const { drawDefinition, drawPosition, structureId } = requested;
  if (!drawDefinition || !structureId) return requested;
  return { ...requested, structureId: placementStructureId({ drawDefinition, drawPosition, structureId }) };
}

/**
 * A removal names its seat by drawPosition or by the participant in it. Named by the participant, the seat's drawPosition
 * is found first, so that both forms are asked the same refusals and disable the same links. A participant not
 * positioned in the structure names no seat, and is refused before anything is written.
 */
function seatOfParticipant(
  requested: RemoveDrawPositionAssignmentArgs,
): { params: RemoveDrawPositionAssignmentArgs; error?: undefined } | (ResultType & { params?: undefined }) {
  const { drawDefinition, drawPosition, participantId, structureId } = requested;
  if (drawPosition !== undefined || !participantId || !drawDefinition || !structureId) return { params: requested };
  const { structure } = findStructure({ drawDefinition, structureId });
  // a structure that cannot be found is reported by the removal as it always has been
  if (!structure) return { params: requested };
  const seat = getPositionAssignments({ structure }).positionAssignments?.find(
    (assignment) => assignment.participantId === participantId,
  );
  if (!seat)
    return decorateResult({
      result: { error: MISSING_DRAW_POSITION },
      info: 'the participant is not positioned in the structure',
      context: { participantId, structureId },
      stack: 'removeDrawPositionAssignment',
    });
  return { params: { ...requested, drawPosition: seat.drawPosition } };
}

export function removeDrawPositionAssignment(
  args: RemoveDrawPositionAssignmentArgs,
): ResultType & { participantId?: string } {
  const seated = seatOfParticipant(args);
  if (!seated.params) return seated;
  const params = throughContainer(seated.params);
  // a seat a matchUp not yet decided still owes is not given a BYE where its arrival would then be refused
  const { drawDefinition, structureId, drawPosition, replaceWithBye } = params;
  // a consolation or playoff participant who arrived from a result that stands is not removed until it is cleared;
  // replaced with a BYE, the removal records that they declined the consolation, and is accepted
  const structure =
    drawDefinition && structureId ? findStructure({ drawDefinition, structureId }).structure : undefined;
  // a seat the structure does not have is refused before anything reads it as an elimination seat (`isStructureDrawPosition`)
  if (structure && drawPosition !== undefined && !isStructureDrawPosition({ structure, drawPosition })) {
    return decorateResult({
      result: { error: INVALID_DRAW_POSITION },
      stack: 'removeDrawPositionAssignment',
      context: { drawPosition },
    });
  }
  // a BYE has no entry to withdraw, and a seat holding nothing has nothing to remove (`seatRemovalRefusal`)
  const seat = structure
    ? getPositionAssignments({ structure }).positionAssignments?.find(
        (assignment) =>
          (params.participantId && assignment.participantId === params.participantId) ||
          (drawPosition && assignment.drawPosition === drawPosition),
      )
    : undefined;
  if (structure && (seat || drawPosition !== undefined)) {
    const refusal = seatRemovalRefusal({ seat, entryStatus: params.entryStatus });
    if (refusal) {
      return decorateResult({
        result: { error: refusal },
        info: 'drawPosition holds no entry to withdraw',
        context: { drawPosition: seat?.drawPosition ?? drawPosition },
        stack: 'removeDrawPositionAssignment',
      });
    }
    // removing nothing succeeds and writes nothing; replaced with a BYE, an empty seat is given one
    if (isEmptySeat(seat) && !replaceWithBye) return { ...SUCCESS };
  }
  // a BYE whose opponent has played on from it is not removed, nor replaced (`heldByeSeatRefusal`)
  const held = heldByeRemovalRefusal({ drawDefinition, structureId, seat });
  if (held) return held;
  // `positionActions` asks the same refusal before it offers REMOVE or WITHDRAW (`arrivedRemovalRefusal`)
  const arrived =
    structure &&
    drawDefinition &&
    drawPosition &&
    arrivedRemovalRefusal({
      inContextDrawMatchUps: () => getAllDrawMatchUps({ inContext: true, drawDefinition }).matchUps ?? [],
      stack: 'removeDrawPositionAssignment',
      replaceWithBye,
      drawDefinition,
      drawPosition,
      structure,
    });
  if (arrived) return arrived;
  if (replaceWithBye && drawDefinition && structureId && drawPosition) {
    const reserved = reservedSeatRefusal({
      inContextDrawMatchUps: () => getAllDrawMatchUps({ inContext: true, drawDefinition }).matchUps ?? [],
      stack: 'removeDrawPositionAssignment',
      placing: 'BYE',
      vacating: true,
      drawDefinition,
      drawPosition,
      structureId,
    });
    if (reserved) return reserved;
  }
  // a BYE whose feeder sends nobody stands: removed, its opponent would wait for good. Found by randomized testing:
  // COMPASS 16/13 with every matchUp completed, a BYE removed from South or West. `positionActions` asks the same
  // refusal before it offers REMOVE at a BYE (`standingByeRefusal`)
  const refusedBye = replaceWithBye
    ? replacementBesideBye({ drawDefinition, structure, drawPosition, seat })
    : drawDefinition &&
      structureId &&
      standingByeRefusal({
        inContextDrawMatchUps: () => getAllDrawMatchUps({ inContext: true, drawDefinition }).matchUps ?? [],
        tournamentRecord: params.tournamentRecord,
        stack: 'removeDrawPositionAssignment',
        event: params.event,
        drawDefinition,
        structureId,
        seat,
      });
  if (refusedBye) return refusedBye;
  // a removal to a BYE of a participant a result sent here is a declined consolation: the BYE records it, so the
  // decline lapses with that result (`resetDrawDefinition`)
  const decline =
    replaceWithBye && structure && drawPosition
      ? declineSource({ drawDefinition, drawPosition, structure })
      : undefined;
  const result = composeDrawMutation(params, removeAssignment);
  if (decline && !result.error) {
    const seat = positionAssignmentsOf(findStructure({ drawDefinition, structureId }).structure)?.find(
      (assignment) => assignment.drawPosition === drawPosition,
    );
    if (seat?.bye)
      Object.assign(seat, { declinedParticipantId: decline.participantId, declinedMatchUpId: decline.matchUpId });
  }
  return withRoundRobinTallies(params, result);
}

/** a BYE whose opponent has a result since it is held (`heldByeSeatRefusal`); a seat holding anything else is not asked */
function heldByeRemovalRefusal({
  drawDefinition,
  structureId,
  seat,
}: {
  seat?: { drawPosition: number; bye?: boolean };
  drawDefinition?: DrawDefinition;
  structureId?: string;
}): ResultType | undefined {
  if (!seat?.bye) return undefined;
  return heldByeSeatRefusal({
    stack: 'removeDrawPositionAssignment',
    drawPositions: [seat.drawPosition],
    drawDefinition,
    structureId,
  });
}

/** a BYE beside a BYE whose matchUp's winner crosses a WINNER link sends nobody across it (`byeBesideByeRefusal`) */
function replacementBesideBye({
  drawDefinition,
  drawPosition,
  structure,
  seat,
}: {
  drawDefinition?: DrawDefinition;
  seat?: { drawPosition: number };
  drawPosition?: number;
  structure?: Structure;
}): ResultType | undefined {
  const byeSeat = seat?.drawPosition ?? drawPosition;
  if (!drawDefinition || !structure || !byeSeat) return undefined;
  return byeBesideByeRefusal({
    stack: 'removeDrawPositionAssignment',
    drawPosition: byeSeat,
    drawDefinition,
    structure,
  });
}

/** The removal itself, against the draw it is given. Not atomic on its own: callers compose first. */
export function removeAssignment(params: RemoveDrawPositionAssignmentArgs): ResultType & { participantId?: string } {
  const stack = 'removeDrawPositionAssignment';

  // Everything the removal can refuse AFTER emptying the seat is asked BEFORE it: a refusal must
  // leave the record as it found it, and nothing here snapshots or restores.
  const refusal = removalRefusal(params);
  if (refusal) return decorateResult({ result: refusal, stack });

  // the exits the removal re-derives keep only the reasons that still describe them, settled once it is complete
  const { result, reduced } = collectReducedExits(() => clearAndReplace(params, stack));
  if (!result.error) settleReducedExitReasons(reduced, params.drawDefinition);
  return result;
}

/**
 * The withdrawn side's reason goes with its exit. Each matchUp here was announced by the removal that re-derived it,
 * in this call and by reference, so its notice carries what is settled here and its stamp is already taken.
 */
function settleReducedExitReasons(reduced: MatchUp[], drawDefinition?: DrawDefinition) {
  for (const matchUp of new Set<MatchUp>(reduced)) dropWithdrawnExitReasons(matchUp, drawDefinition);
}

function clearAndReplace(
  params: RemoveDrawPositionAssignmentArgs,
  stack: string,
): ResultType & { participantId?: string } {
  const {
    tournamentRecord,
    preserveScheduling,
    replaceWithBye,
    drawDefinition,
    destroyPair,
    entryStatus,
    matchUpsMap,
    drawId,
  } = params;
  const waiting = waitingExitIds(drawDefinition);
  const result = clearDrawPosition(params);
  if (result.error) return decorateResult({ result, stack });

  const { participantId } = result;
  const { drawPosition, event, structureId } = params;

  const appliedPolicies =
    getAppliedPolicies({
      tournamentRecord,
      drawDefinition,
      event,
    }).appliedPolicies ?? {};

  if (!!entryStatus && [ALTERNATE, WITHDRAWN].includes(entryStatus) && participantId) {
    const { participant } = findTournamentParticipant({
      tournamentRecord,
      participantId,
    });
    const { participantType, individualParticipantIds } = participant ?? {};
    // The entry writers declare the record, the event and the drawId, and ask for them themselves: destroyPairEntry
    // refuses their absence (`requireParams`) and modifyEntriesStatus reads each one optionally. Through the engine,
    // which resolves the draw from its drawId, all three are present.
    const entryContext = {
      tournamentRecord: tournamentRecord as Tournament,
      drawId: drawId as string,
      event: event as Event,
    };

    if (destroyPair && participantType === PAIR) {
      const result = destroyPairEntry({
        tournamentRecord: entryContext.tournamentRecord,
        event: entryContext.event,
        drawDefinition,
        participantId,
      });
      if (result.error) return decorateResult({ result, stack });
    }
    // The status change is the answer when it is refused (an individual of a DOUBLES pair cannot be an ALTERNATE; an
    // entry still holding another seat cannot change). This runs on the composed copy first (`composeDrawMutation`),
    // so a refusal here leaves the stored record, seat and entries, as it was.
    const statusParticipantIds = destroyPair && participantType === PAIR ? individualParticipantIds : [participantId];
    if (statusParticipantIds) {
      const result = modifyEntriesStatus({
        ...entryContext,
        participantIds: statusParticipantIds,
        drawDefinition,
        entryStatus,
      });
      if (result.error) return decorateResult({ result, stack });
    }
  }

  if (replaceWithBye) {
    const result = assignDrawPositionBye({
      // Forwarded, not defaulted: `undefined` keeps the placement, matching the
      // BYE-assignment default. This path does not set `isPositionAction`, so the
      // ambiguity gate never fires here — removing a participant must not hard-fail
      // because the seat happened to be scheduled.
      preserveScheduling,
      tournamentRecord,
      drawDefinition,
      // the seat cleared above is named by its drawPosition: one named by its participant was resolved to it first
      drawPosition: drawPosition as number,
      structureId,
      matchUpsMap,
      event,
    });
    if (result.error) return decorateResult({ result, stack });
  }

  // an emptied seat now facing a BYE is carried on as generation would carry it
  const carried = carryEmptiedSeatsPastByes({ tournamentRecord, drawDefinition, event });
  if (carried.error) return decorateResult({ result: carried, stack });
  // and a participant now beside a BYE at the source of a WINNER link crosses it
  const crossed = crossByeAdvancementsAcrossLinks({ tournamentRecord, drawDefinition, event });
  if (crossed.error) return decorateResult({ result: crossed, stack });
  // and an exit waiting for an opponent that the BYE's advancement awarded sends its loser on (`sendAwardedLosers`)
  const sent = sendAwardedLosers({ tournamentRecord, drawDefinition, waiting, event });
  if (sent) return decorateResult({ result: sent, stack });
  // and an exit the BYE now stands beside goes on with the participant who exited (`reconcileCarriesPastByes`)
  const carriedOn = reconcileCarriesPastByes({ writeExit: plannedExitWrite, tournamentRecord, drawDefinition, event });
  if (carriedOn?.error) return decorateResult({ result: carriedOn, stack });

  const { structure } = findStructure({ drawDefinition, structureId });
  conditionallyDisableLinkPositioning({
    structure,
    drawPositions: [drawPosition],
  });
  const positionAction = {
    name: 'removeDrawPositionAssignment',
    replaceWithBye,
    drawPosition,
    entryStatus,
    structureId,
  };
  addPositionActionTelemetry({ appliedPolicies, drawDefinition, positionAction });

  return result;
}

/**
 * The refusals `removeDrawPositionAssignment` would otherwise meet only after `clearDrawPosition`
 * had emptied the seat and the entry status had been rewritten.
 *
 * - a LUCKY_DRAW holds at most one BYE: replacing a participant with a second is refused by
 *   `assignDrawPositionBye` (`LUCKY_DRAW_BYE_LIMIT`) — asked here of the seat as it stands.
 * - a PAIR dissolved on withdrawal (`destroyPair`) must be destroyable: `destroyGroupEntry`'s own
 *   refusals, with the seat being emptied excused from its "still assigned" check.
 */
function removalRefusal(params: RemoveDrawPositionAssignmentArgs): { error?: ErrorType } | undefined {
  const { tournamentRecord, replaceWithBye, drawDefinition, destroyPair, entryStatus, structureId, event } = params;
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return undefined; // clearDrawPosition reports a missing structure as it always has

  // the removal directs the seat's matchUps along the draw's links; a link that cannot say which round it
  // directs is refused there — after the seat was cleared — so a malformed draw is refused here, unchanged
  const malformed = getMalformedRoundLink(drawDefinition);
  if (malformed) return malformed;

  const positionAssignments = getPositionAssignments({ structure }).positionAssignments ?? [];
  // found as clearDrawPosition finds it
  const seat = positionAssignments.find(
    (assignment) =>
      (params.participantId && assignment.participantId === params.participantId) ||
      (params.drawPosition && assignment.drawPosition === params.drawPosition),
  );
  if (!seat) return undefined;

  const { drawType } = drawDefinition;
  if (
    replaceWithBye &&
    !seat.bye &&
    luckyDrawByeLimitReached({ drawType, positionAssignments, drawPosition: seat.drawPosition })
  )
    return { error: LUCKY_DRAW_BYE_LIMIT };

  const participantId = params.participantId ?? seat.participantId;
  if (!destroyPair || !participantId || !entryStatus || ![ALTERNATE, WITHDRAWN].includes(entryStatus)) return undefined;

  const { participant } = findTournamentParticipant({ tournamentRecord, participantId });
  if (participant?.participantType !== PAIR) return undefined;

  return groupEntryDestructionError({
    releasedSeat: { drawId: drawDefinition.drawId, structureId, drawPosition: seat.drawPosition },
    // asked for by the refusal itself (`requireParams`), which refuses their absence
    tournamentRecord: tournamentRecord as Tournament,
    event: event as Event,
    participantId,
  });
}
