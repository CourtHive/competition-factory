import { hasResult, swapRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { swapByeBesideByeRefusal } from './byeBesideByeAcrossWinnerLink';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { definedAttributes } from '@Tools/definedAttributes';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { overlap } from '@Tools/arrays';

// constants and types
import { SWAP_PARTICIPANTS, SWAP_PARTICIPANT_METHOD } from '@Constants/positionActionConstants';
import { DrawDefinition, Event, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';
import { DRAW } from '@Constants/drawDefinitionConstants';

type GetValidSwapActionArgs = {
  tournamentParticipants?: HydratedParticipant[];
  positionAssignments?: PositionAssignment[];
  possiblyDisablingAction?: boolean;
  inactiveDrawPositions?: number[];
  onlyAssignedPositions?: boolean;
  activeDrawPositions: number[];
  /** the policy lists SWAP in `activePositionOverrides`: seats with results are offered too */
  activeSwapOverride?: boolean;
  returnParticipants?: boolean;
  drawDefinition: DrawDefinition;
  byeDrawPositions: number[];
  isByePosition?: boolean;
  drawPosition: number;
  structure: Structure;
  structureId: string;
  drawId: string;
  event?: Event;
};

export function getValidSwapAction({
  onlyAssignedPositions = true,
  activeSwapOverride,
  possiblyDisablingAction,
  tournamentParticipants,
  inactiveDrawPositions,
  activeDrawPositions,
  positionAssignments,
  returnParticipants,
  byeDrawPositions,
  drawDefinition,
  isByePosition,
  drawPosition,
  structureId,
  structure,
  drawId,
  event,
}: GetValidSwapActionArgs) {
  const isActive = activeDrawPositions.includes(drawPosition);
  if (isActive && !activeSwapOverride) return {};

  // assignmentCheck is used to filter out unassigned drawPositions
  const assignmentCheck = (assignment: PositionAssignment) =>
    !onlyAssignedPositions || assignment.participantId || assignment.qualifier || assignment.bye;

  // availableDrawPositions filters out selectedDrawPosition
  // and if selectedDrawPosition is a BYE it filters out other drawPositions which are assigned BYEs
  // under the override, seats with results are candidates too (`activeSeatSwappable`)
  const candidateDrawPositions = activeSwapOverride
    ? [...(inactiveDrawPositions ?? []), ...activeDrawPositions]
    : inactiveDrawPositions;
  const availableDrawPositions = candidateDrawPositions?.filter(
    (position) => position !== drawPosition && !(isByePosition && byeDrawPositions.includes(position)),
  );
  const activeSeatSwappable = activeSeatSwap({ activeDrawPositions, positionAssignments, drawPosition });
  const { matchUps } = getAllStructureMatchUps({
    afterRecoveryTimes: false,
    inContext: true,
    drawDefinition,
    structure,
    event,
  });

  // a seat the swap would be refused with (`swapRefusal`, `swapByeBesideByeRefusal`, CONTRADICTORY_POSITION_ACTION)
  // is not offered
  const contradicts = contradictingSwap({ drawDefinition, drawPosition, structure, matchUps });

  // filteredAssignments are all assignements which are availble and pass assignmentCheck
  const filteredAssignments =
    positionAssignments?.filter(
      (assignment) =>
        assignmentCheck(assignment) &&
        availableDrawPositions?.includes(assignment.drawPosition) &&
        activeSeatSwappable(assignment) &&
        !contradicts(assignment.drawPosition) &&
        !swapByeBesideByeRefusal({
          drawPositions: [drawPosition, assignment.drawPosition],
          stack: SWAP_PARTICIPANT_METHOD,
          drawDefinition,
          structure,
        }),
    ) ?? [];

  // get relevant drawPositions => relevantMatchUps => sides => sourceDrawPositionRanges
  const filteredDrawPositions = filteredAssignments.map(({ drawPosition }) => drawPosition);
  const relevantMatchUps = matchUps.filter(({ drawPositions }) => overlap(drawPositions, filteredDrawPositions));
  const sourceDrawPositionRangeMap = Object.assign(
    {},
    ...relevantMatchUps
      .map((matchUp) => {
        return matchUp.sides
          ?.filter(({ sourceDrawPositionRange }) => sourceDrawPositionRange)
          .map(({ drawPosition, sourceDrawPositionRange }) => ({
            [drawPosition as number]: sourceDrawPositionRange,
          }));
      })
      .flat(),
  );

  // availableAssignmentsMap is used to attach participant object to all filteredAssignments
  // which have a participant assginment so the client/UI has all relevant drawPosition details
  const availableParticipantIds = filteredAssignments.map((assignment) => assignment.participantId).filter(Boolean);
  const participantsAvailable = (tournamentParticipants ?? []).filter((participant) =>
    availableParticipantIds.includes(participant.participantId),
  );
  const availableParticipantsMap = Object.assign(
    {},
    ...participantsAvailable.map((participant) => ({
      [participant.participantId]: participant,
    })),
  );

  const availableAssignments = filteredAssignments.map((assignment: any) => {
    const participant = availableParticipantsMap?.[assignment.participantId];

    const sourceDrawPositionRange = sourceDrawPositionRangeMap[assignment.drawPosition];

    return definedAttributes({
      ...assignment,
      participant: returnParticipants ? makeDeepCopy(participant, false, true) : undefined,
      sourceDrawPositionRange,
    });
  });

  if (availableAssignments.length) {
    const validSwapAction = {
      payload: { drawId, structureId, drawPositions: [drawPosition] },
      willDisableLinks: possiblyDisablingAction,
      method: SWAP_PARTICIPANT_METHOD,
      type: SWAP_PARTICIPANTS,
      availableAssignments,
    };
    return { validSwapAction };
  }

  return {};
}

/**
 * A swap that involves a seat with a result (allowed only under `activePositionOverrides`) is offered only between two
 * seats that each hold a participant. The swap then exchanges who stands at each seat and the results stay with the
 * seats, so the moved participants take them over: the way to correct a misplaced player after play has started. A
 * seat with a result swapped with a BYE, an empty seat or a seat waiting for a qualifier would leave results with
 * nobody, or take back an advancement already played on, and the writer refuses those (`DRAW_POSITION_ACTIVE`,
 * CONTRADICTORY_POSITION_ACTION).
 */
function activeSeatSwap({
  activeDrawPositions,
  positionAssignments,
  drawPosition,
}: {
  positionAssignments?: PositionAssignment[];
  activeDrawPositions: number[];
  drawPosition: number;
}): (target: PositionAssignment) => boolean {
  const own = positionAssignments?.find((assignment) => assignment.drawPosition === drawPosition);
  return (target: PositionAssignment) => {
    const involvesActive =
      activeDrawPositions.includes(drawPosition) || activeDrawPositions.includes(target.drawPosition);
    return !involvesActive || (!!own?.participantId && !!target.participantId);
  };
}

/**
 * Whether the writer would refuse a swap of `drawPosition` with a given seat because the swap contradicts the draw's
 * results: the same predicate `swapDrawPositionAssignments` asks before it writes (`swapRefusal`), so an offered swap
 * submitted unchanged is not refused with CONTRADICTORY_POSITION_ACTION. Such a refusal starts from a result in the
 * structure, or from a placement across a link out of it (a qualifier a BYE sent into the main draw), so a structure
 * with neither answers without hydrating the draw. Found by randomized testing: a BYE offered in a swap after the
 * opponent it advanced was defaulted in the next round, and a swap offered that moved a qualifier placed past a BYE.
 */
function contradictingSwap({
  drawDefinition,
  drawPosition,
  structure,
  matchUps,
}: {
  drawDefinition: DrawDefinition;
  matchUps: HydratedMatchUp[];
  drawPosition: number;
  structure: Structure;
}): (target: number) => boolean {
  // a qualifying structure places into the main draw (a DRAW-fed link), a BYE's winner included
  const placesAcross = drawDefinition.links?.some(
    (link) => link?.source?.structureId === structure.structureId && link.target?.feedProfile === DRAW,
  );
  if (!placesAcross && !matchUps.some(hasResult)) return () => false;
  const inContextDrawMatchUps = getAllDrawMatchUps({ drawDefinition, inContext: true }).matchUps ?? [];
  return (target: number) =>
    !!swapRefusal({ drawPositions: [drawPosition, target], inContextDrawMatchUps, drawDefinition, structure });
}
