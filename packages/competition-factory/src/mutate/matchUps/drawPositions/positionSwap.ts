import { plannedExitWrite } from '@Mutate/matchUps/matchUpStatus/plannedExitWrite';
import { conditionallyDisableLinkPositioning } from '@Mutate/drawDefinitions/positionGovernor/conditionallyDisableLinkPositioning';
import { crossByeAdvancementsAcrossLinks } from '@Mutate/drawDefinitions/positionGovernor/crossLinksThroughByes';
import { addPositionActionTelemetry } from '@Mutate/drawDefinitions/positionGovernor/addPositionActionTelemetry';
import { modifyDrawNotice, modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { assignDrawPositionQualifier } from '@Mutate/matchUps/drawPositions/assignDrawPositionQualifier';
import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { settleForwardConsequences } from '@Mutate/matchUps/matchUpStatus/settleForwardConsequences';
import { drawPositionAssignmentRefusal } from '@Query/drawDefinition/drawPositionAssignmentRefusal';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { removeAssignment } from '@Mutate/drawDefinitions/removeDrawPositionAssignment';
import { assignDrawPosition } from '@Mutate/matchUps/drawPositions/positionAssignment';
import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';
import { isStructureDrawPosition } from '@Query/structure/isStructureDrawPosition';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { swapPositionRefusal } from '@Query/drawDefinition/swapPositionRefusal';
import { composeDrawMutation } from '@Mutate/drawDefinitions/composeThenWrite';
import { updateSideLineUp } from '@Mutate/matchUps/lineUps/updateSideLineUp';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { resetLineUps } from '@Mutate/matchUps/lineUps/resetLineUps';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { findStructure } from '@Acquire/findStructure';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants
import { CONTAINER } from '@Constants/drawDefinitionConstants';
import { SWAP_PARTICIPANT_METHOD } from '@Constants/positionActionConstants';
import { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import {
  DRAW_POSITION_ACTIVE,
  INVALID_DRAW_POSITION,
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  MISSING_EVENT,
  MISSING_STRUCTURE_ID,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import type {
  ContainerStructure,
  DrawDefinition,
  Event,
  ItemStructure,
  PositionAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

/**
 * A seat reserved for a qualifier that no qualifier has filled yet. `qualifier: true` stays on a seat when a
 * qualifier is placed there (it marks the participant as a qualifier, e.g. for a 'Q' beside the name); it is
 * removed when the position is cleared, and it travels with the qualifier when positions are swapped.
 */
function isQualifierPlaceholder({ qualifier, participantId }: { qualifier?: boolean; participantId?: string }) {
  return !!qualifier && !participantId;
}

/**
 * Swaps the occupants of two drawPositions.
 *
 * A seat that holds nobody is swapped too: its partner's occupant moves there and the partner's seat is left empty.
 * A BYE that moves is removed and placed again, so the opponent it advanced is taken back and its new opponent advanced.
 *
 * COMPOSE, THEN WRITE: a swap with a BYE is two removals, a BYE placement and an assignment, and a later step
 * can refuse after the earlier ones wrote. So it is composed on a working copy first and written only if it
 * composed (`composeDrawMutation`): every refusal leaves the stored record as it was.
 */
type SwapDrawPositionAssignmentsArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  /** the two drawPositions to swap */
  drawPositions: number[];
  structureId: string;
  event: Event;
};

/** what a swap of two seats works on, once the seats are resolved to their assignments */
type SeatSwapArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  assignments: PositionAssignment[];
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  matchUpsMap: MatchUpsMap;
  structure: Structure;
  event: Event;
};

export function swapDrawPositionAssignments(params: SwapDrawPositionAssignmentsArgs): ResultType {
  return withRoundRobinTallies(params, composeDrawMutation(params, swapAssignments));
}

function swapAssignments({
  tournamentRecord,
  drawDefinition,
  drawPositions,
  structureId: givenStructureId,
  event,
}: SwapDrawPositionAssignmentsArgs) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  if (!givenStructureId) return { error: MISSING_STRUCTURE_ID };
  if (!event) return { error: MISSING_EVENT };
  if (drawPositions?.length !== 2) return { error: INVALID_VALUES, drawPositions };

  const matchUpsMap = getMatchUpsMap({ drawDefinition });

  const { matchUps: inContextDrawMatchUps } = getAllDrawMatchUps({
    inContext: true,
    drawDefinition,
    matchUpsMap,
  });

  const found = findStructure({ drawDefinition, structureId: givenStructureId });
  if (!found.structure) return { error: STRUCTURE_NOT_FOUND };

  const seatRefusal = swapSeatRefusal({ structure: found.structure, drawPositions });
  if (seatRefusal) return seatRefusal;
  // a round robin group's seats are swapped through its container, as they are placed (`placementStructureId`)
  const structure = found.containingStructure ?? found.structure;
  const { structureId } = structure;
  addMissingSeats({ structure, drawPositions });

  // every refusal the swap meets, asked before any write: `positionActions` asks the same of each swap it offers
  const refused = swapPositionRefusal({
    inContextDrawMatchUps: () => inContextDrawMatchUps ?? [],
    drawDefinition,
    drawPositions,
    structure,
  });
  if (refused) return refused;

  const appliedPolicies =
    getAppliedPolicies({
      tournamentRecord,
      drawDefinition,
      event,
    }).appliedPolicies ?? {};

  let result;
  if (structure.structureType === CONTAINER) {
    // { structureType: CONTAINER } indicates that the swap is within a ROUND ROBIN structure
    result = roundRobinSwap({
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      drawPositions,
      matchUpsMap,
      structure,
      event,
    });
  } else {
    // if not a CONTAINER then swap occurs within elimination structure
    result = eliminationSwap({
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      drawPositions,
      matchUpsMap,
      structure,
      event,
    });
  }

  if (result.error) return result;

  if (structure.structureType !== CONTAINER) {
    const settled = settleAcrossTheDraw({ tournamentRecord, drawDefinition, event });
    if (settled?.error) return settled;
  }

  conditionallyDisableLinkPositioning({ structure, drawPositions });
  const positionAction = {
    name: SWAP_PARTICIPANT_METHOD,
    drawPositions,
    structureId,
  };
  addPositionActionTelemetry({ appliedPolicies, drawDefinition, positionAction });

  modifyPositionAssignmentsNotice({
    tournamentId: tournamentRecord?.tournamentId,
    drawDefinition,
    structure,
    event,
  });

  if (event.eventType === TEAM_EVENT) {
    // update side lineUps for drawPositions that were swapped
    const inContextTargetMatchUps = getAllStructureMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] },
      inContext: true,
      structure,
    }).matchUps.filter((matchUp) =>
      matchUp.drawPositions?.some((drawPosition) => drawPositions.includes(drawPosition)),
    );
    const structureMatchUps = getAllStructureMatchUps({
      matchUpFilters: { matchUpTypes: [TEAM_MATCHUP] },
      structure,
    }).matchUps;

    inContextTargetMatchUps.forEach((inContextTargetMatchUp) => {
      (inContextTargetMatchUp.sides ?? []).forEach((inContextSide) => {
        const drawPosition = inContextSide?.drawPosition;
        if (drawPosition !== undefined && drawPositions.includes(drawPosition)) {
          const teamParticipantId = inContextSide.participantId;
          const matchUp = structureMatchUps.find(({ matchUpId }) => matchUpId === inContextTargetMatchUp.matchUpId)!; // same structure and TEAM filter
          const drawPositionSideIndex = inContextTargetMatchUp?.sides?.reduce<number | undefined>(
            (index, side, i) => (side.drawPosition === drawPosition ? i : index),
            undefined,
          );

          updateSideLineUp({
            inContextTargetMatchUp,
            drawPositionSideIndex,
            teamParticipantId,
            tournamentRecord,
            drawDefinition,
            matchUp,
            event,
          });
        }
      });
    });
  }
  modifyDrawNotice({ drawDefinition, structureIds: [structureId] });

  return { ...SUCCESS };
}

type DrawPositionSwap<S extends Structure> = Omit<SeatSwapArgs, 'assignments' | 'structure'> & {
  drawPositions: number[];
  structure: S;
};

function eliminationSwap({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  drawPositions,
  matchUpsMap,
  structure,
  event,
}: DrawPositionSwap<ItemStructure>) {
  // if not a CONTAINER then swap occurs within elimination structure
  // a structure without a positionAssignments array is read as one with none (addMissingSeats has seated both)
  const assignments = (structure?.positionAssignments ?? []).filter((assignment) =>
    drawPositions?.includes(assignment.drawPosition),
  );

  // if both positions are BYE no need to do anything
  if (assignments.filter(({ bye }) => bye).length === 2) return { ...SUCCESS };

  // if both positions are unfilled qualifier seats no need to do anything
  if (assignments.filter(isQualifierPlaceholder).length === 2) return { ...SUCCESS };

  // a PLACED qualifier is a participant and swaps as one, keeping its `qualifier` flag (see isQualifierPlaceholder)
  const isByeSwap = assignments.some((assignment: PositionAssignment) => assignment.bye);
  const movesParticipant = assignments.some((assignment: PositionAssignment) => assignment.participantId);
  const swapArgs = {
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    assignments,
    matchUpsMap,
    structure,
    event,
  };

  if (isByeSwap && movesParticipant) return swapParticipantIdWithBYE(swapArgs);
  if (isByeSwap) return moveByeToVacantSeat(swapArgs);
  return eliminationPosiitonSwap(swapArgs);
}

/**
 * What the swap's new seating sends on, as the same seating reached by placement would.
 *
 * - A participant now beside a BYE at the source of a WINNER link crosses it (`crossByeAdvancementsAcrossLinks`): a
 *   PAGE_PLAYOFF's Qualifier 1 participant swapped with its BYE was taken out of the Final and never sent back there.
 * - A participant moved onto a seat whose matchUp is already decided for that seat goes on to the next round
 *   (`settleForwardConsequences`), as a qualifier placed there does: a participant swapped with a reserved qualifier
 *   seat whose opponent had been defaulted stood in round 1 with the win and never reached round 2.
 *
 * Both found by randomized testing. The swap is composed on a working copy, so a refusal here writes nothing.
 */
function settleAcrossTheDraw({
  tournamentRecord,
  drawDefinition,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  event: Event;
}): ResultType | undefined {
  const crossed = crossByeAdvancementsAcrossLinks({ tournamentRecord, drawDefinition, event });
  if (crossed.error) return crossed;
  return settleForwardConsequences({ writeExit: plannedExitWrite, tournamentRecord, drawDefinition, event });
}

/**
 * The two drawPositions must be two seats of the structure. A drawPosition repeated, or one the structure does not
 * have, used to be accepted and emptied the seat it was paired with.
 */
function swapSeatRefusal({
  structure,
  drawPositions,
}: {
  structure: Structure;
  drawPositions: number[];
}): ResultType | undefined {
  const stack = 'swapDrawPositionAssignments';
  const [first, second] = drawPositions;
  if (first === second) {
    return decorateResult({ result: { error: INVALID_VALUES }, context: { drawPositions }, stack });
  }
  const unknown = drawPositions.find((drawPosition) => !isStructureDrawPosition({ structure, drawPosition }));
  if (unknown !== undefined) {
    return decorateResult({ result: { error: INVALID_DRAW_POSITION }, context: { drawPosition: unknown }, stack });
  }
  return undefined;
}

/**
 * A seat one of the structure's matchUps lists but no positionAssignment records holds nobody: it is given an empty
 * assignment, so the swap moves its partner's occupant there rather than dropping it.
 */
function addMissingSeats({ structure, drawPositions }: { structure: Structure; drawPositions: number[] }) {
  const holders = [structure, ...(structuresOf(structure) ?? [])];
  const recorded = (drawPosition: number) =>
    holders.some((holder) =>
      positionAssignmentsOf(holder)?.some((assignment) => assignment.drawPosition === drawPosition),
    );
  for (const drawPosition of drawPositions.filter((drawPosition) => !recorded(drawPosition))) {
    const holder = holders.find((item) =>
      matchUpsOf(item)?.some((matchUp) => matchUp.drawPositions?.includes(drawPosition)),
    );
    // a seat holder without a positionAssignments array is treated as one with an empty array
    if (holder && !positionAssignmentsOf(holder)) {
      (holder as ItemStructure).positionAssignments = [];
    }
    positionAssignmentsOf(holder)?.push({ drawPosition });
  }
}

function swapParticipantIdWithBYE({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  assignments,
  matchUpsMap,
  structure,
  event,
}: SeatSwapArgs) {
  // remove the assignment that has a participantId
  const originalByeAssignment = assignments.find(({ bye }) => bye)!;
  const originalParticipantIdAssignment = assignments.find(({ participantId }) => participantId)!;
  const originalByeDrawPosition = originalByeAssignment.drawPosition;
  const { participantId, drawPosition: originalParticipantIdDrawPosition } =
    originalParticipantIdAssignment as PositionAssignment & { participantId: string };
  // clearing a position removes its `qualifier` flag; a placed qualifier takes it to the seat it moves to
  const { qualifier } = originalParticipantIdAssignment;
  const { structureId } = structure;

  const refusal = byeSwapRefusal({ tournamentRecord, drawDefinition, assignments, structure, event });
  if (refusal) return refusal;

  // remove both drawPosition assignments
  let result = removeAssignment({
    drawPosition: originalByeDrawPosition,
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    structureId,
    matchUpsMap,
  });
  if (result.error) return result;

  result = removeAssignment({
    drawPosition: originalParticipantIdDrawPosition,
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    structureId,
    matchUpsMap,
  });
  if (result.error) return result;

  result = assignDrawPositionBye({
    drawPosition: originalParticipantIdDrawPosition,
    tournamentRecord,
    drawDefinition,
    structureId,
    matchUpsMap,
    event,
  });
  if (result.error) return result;

  // replace the original byeAssignment with participantId
  result = assignDrawPosition({
    drawPosition: originalByeDrawPosition,
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    structureId,
    participantId,
    matchUpsMap,
    event,
  });
  if (result.error) return result;
  if (qualifier) originalByeAssignment.qualifier = true;

  return { ...SUCCESS };
}

/**
 * A BYE swapped with a seat that holds no participant (an empty seat, or one reserved for a qualifier) moves there,
 * and the other seat's state moves to where the BYE was. Removed and placed again rather than relabelled, so the
 * opponent the BYE advanced is taken back and its new opponent is advanced.
 */
function moveByeToVacantSeat({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  assignments,
  matchUpsMap,
  structure,
  event,
}: SeatSwapArgs): ResultType {
  // a BYE and a seat that is not one: the caller routes no other pair here
  const byeDrawPosition = assignments.find((assignment) => assignment.bye)!.drawPosition;
  const { drawPosition: vacantDrawPosition, qualifier } = assignments.find((assignment) => !assignment.bye)!;
  const { structureId } = structure;

  // a reserved qualifier seat is cleared too: a BYE is not placed on a seat that is reserved
  const cleared = qualifier ? [byeDrawPosition, vacantDrawPosition] : [byeDrawPosition];
  for (const drawPosition of cleared) {
    const result = removeAssignment({
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      drawPosition,
      structureId,
      matchUpsMap,
    });
    if (result.error) return result;
  }

  let result: ResultType = assignDrawPositionBye({
    drawPosition: vacantDrawPosition,
    tournamentRecord,
    drawDefinition,
    structureId,
    matchUpsMap,
    event,
  });
  if (result.error) return result;

  if (qualifier) {
    result = assignDrawPositionQualifier({
      drawPosition: byeDrawPosition,
      tournamentRecord,
      drawDefinition,
      structureId,
      matchUpsMap,
      event,
    });
    if (result.error) return result;
  }

  return { ...SUCCESS };
}

function eliminationPosiitonSwap({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  assignments,
  matchUpsMap,
  structure,
  event,
}: SeatSwapArgs & { structure: ItemStructure }) {
  // preserves order of drawPositions in original positionAssignments array
  // while insuring that all attributes are faithfully copied over and only drawPosition is swapped
  const newAssignments = Object.assign(
    {},
    ...assignments.map((assignment, index) => {
      const { drawPosition } = assignment;
      const newAssignment = { ...assignments[1 - index], drawPosition };
      return { [drawPosition]: newAssignment };
    }),
  );

  structure.positionAssignments = structure.positionAssignments!.map(
    (assignment) => newAssignments[assignment.drawPosition] || assignment,
  );

  resetLineUps({
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    assignments,
    structure,
    event,
  });

  return { ...SUCCESS };
}

function roundRobinSwap({
  inContextDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  drawPositions,
  matchUpsMap,
  structure,
  event,
}: DrawPositionSwap<ContainerStructure>) {
  const assignments = structure.structures?.reduce<PositionAssignment[]>((assignments, structure) => {
    // a group without a positionAssignments array is read as one with none
    const structureAssignments = ((structure as ItemStructure)?.positionAssignments ?? []).filter((assignment) =>
      drawPositions?.includes(assignment.drawPosition),
    );
    assignments.push(...structureAssignments);
    return assignments;
  }, []);

  // if both positions are BYE no need to do anything
  if (assignments.filter(({ bye }) => bye).length === 2) return { ...SUCCESS };

  // if both positions are unfilled qualifier seats no need to do anything
  if (assignments.filter(isQualifierPlaceholder).length === 2) return { ...SUCCESS };

  const isByeSwap = assignments.some(({ bye }) => bye);
  const movesParticipant = assignments.some(({ participantId }) => participantId);

  // asked before resetLineUps, the first write
  const refusal = isByeSwap
    ? byeSwapRefusal({ tournamentRecord, drawDefinition, assignments, structure, event })
    : undefined;
  if (refusal) return refusal;

  resetLineUps({
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    assignments,
    structure,
    event,
  });

  if (isByeSwap) {
    // refused above if it could be refused at all; a failure past that point is still reported
    const swapArgs = {
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      assignments,
      matchUpsMap,
      structure,
      event,
    };
    const result = movesParticipant ? swapParticipantIdWithBYE(swapArgs) : moveByeToVacantSeat(swapArgs);
    if (result.error) return result;
  } else {
    // for Round Robin the positionAssignments are distributed across structures
    // so the strategy of creating a new positionAssignments array won't work
    const originalAssignments = makeDeepCopy(assignments, false, true);
    assignments.forEach((assignment, index) => {
      const newParticipantId = originalAssignments[1 - index].participantId;
      assignment.qualifier = originalAssignments[1 - index].qualifier;
      assignment.participantId = newParticipantId;
    });
  }

  return { ...SUCCESS };
}

/**
 * What `swapParticipantIdWithBYE` would refuse only after emptying both seats: the participant's seat
 * is active (it cannot be cleared), or the participant cannot be placed on the BYE's seat
 * (`assignDrawPosition`'s refusals — a seed outside its block, chiefly). Asked before the first write.
 * The BYE's own seat is never refused for being active: `clearDrawPosition` exempts a BYE.
 */
function byeSwapRefusal({
  tournamentRecord,
  drawDefinition,
  assignments,
  structure,
  event,
}: Omit<SeatSwapArgs, 'inContextDrawMatchUps' | 'matchUpsMap'>): ResultType | undefined {
  const byeAssignment = assignments.find(({ bye }) => bye);
  const participantAssignment = assignments.find(({ participantId }) => participantId);
  if (!byeAssignment || !participantAssignment) return undefined;
  const { structureId } = structure;

  const { activeDrawPositions } = getStructureDrawPositionProfiles({ drawDefinition, structureId });
  if (activeDrawPositions.includes(participantAssignment.drawPosition)) return { error: DRAW_POSITION_ACTIVE };

  return drawPositionAssignmentRefusal({
    vacatedDrawPositions: [participantAssignment.drawPosition],
    participantId: participantAssignment.participantId,
    drawPosition: byeAssignment.drawPosition,
    tournamentRecord,
    drawDefinition,
    structureId,
    event,
  });
}
