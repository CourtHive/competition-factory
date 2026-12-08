import { getPositionedParticipants } from './getPositionedParticipants';
import { getParticipantPlacement } from './getParticipantPlacement';
import { getAvoidanceConflicts } from './getAvoidanceConflicts';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { generateRange, randomPop } from '@Tools/arrays';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { getSwapOptions } from './getSwapOptions';

// constants and types
import { ErrorType, INVALID_ASSIGNMENT } from '@Constants/errorConditionConstants';
import { PositionAssignment } from '@Types/tournamentTypes';
import type { HydratedParticipant } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { IdCollections } from '@Types/factoryTypes';

type GeneratePositioningCandidateArgs = {
  participantIdGroups?: { [key: string]: string[] };
  initialPositionAssignments: PositionAssignment[]; // positionAssignments before any new participants placed
  policyAttributes?: { [key: string]: any }[];
  drawPositionGroups: number[][]; // drawPositions paird with their initial round opponent drawPosition
  unseededParticipantIds: string[];
  allGroups: { [key: string]: any }; // map of values and participantIds which have those values
  unseededByePositions?: number[];
  drawPositionChunks: number[][][]; // drawPositions grouped by round starting with the final round
  participantsWithGroupings: HydratedParticipant[]; //  participants with added team/group/pair participantIds arrays
  opponentsToPlaceCount: number;
  idCollections: IdCollections;
  pairedPriority?: boolean; // flag whether to prioritize positions which already have one opponent placed
  drawSize?: number;
  random?: () => number;
};

export function generatePositioningCandidate(params: GeneratePositioningCandidateArgs) {
  const {
    initialPositionAssignments,
    participantsWithGroupings,
    opponentsToPlaceCount,
    unseededByePositions,
    drawPositionGroups,
    policyAttributes,
    idCollections,
    allGroups,
    random,
  } = params;

  const errors: ErrorType[] = [];
  let groupKey: string | undefined;

  const groupSize = Math.min(...(drawPositionGroups ?? []).map((dpg) => dpg?.length).filter(Boolean));
  const isRoundRobin = groupSize > 2;

  const candidatePositionAssignments = makeDeepCopy(initialPositionAssignments, false, true).filter(
    (assignment) => !assignment.qualifier,
  );

  // all drawPositions which are available for placement (excluding qualifier placeholders)
  const potentialDrawPositions = initialPositionAssignments
    .filter(
      (assignment) =>
        !assignment.participantId &&
        !assignment.qualifier &&
        (!assignment.bye || unseededByePositions?.includes(assignment.drawPosition)),
    )
    .map((assignment) => assignment.drawPosition);

  generateRange(0, opponentsToPlaceCount).forEach(() => {
    const { newGroupKey, selectedParticipantId, targetDrawPosition } = getParticipantPlacement({
      ...params,
      candidatePositionAssignments,
      allGroups,
      groupKey,
    });
    groupKey = newGroupKey;

    candidatePositionAssignments.forEach((assignment) => {
      if (assignment.drawPosition === targetDrawPosition) {
        assignment.participantId = selectedParticipantId;
      }
    });
  });

  let positionedParticipants = getPositionedParticipants({
    candidatePositionAssignments,
    participantsWithGroupings,
    policyAttributes,
    idCollections,
  });

  let groupedParticipants = groupByDrawPositions(positionedParticipants, drawPositionGroups);
  let avoidanceConflicts = getAvoidanceConflicts({
    groupedParticipants,
    isRoundRobin,
  });

  let attempts = 0;
  while (attempts < 20 && avoidanceConflicts.length) {
    const swapOptions = getSwapOptions({
      positionedParticipants,
      potentialDrawPositions,
      avoidanceConflicts,
      drawPositionGroups,
      isRoundRobin,
    });
    if (swapOptions.length) {
      const result = swapAssignedPositions({
        candidatePositionAssignments,
        swapOptions,
        random,
      });
      if (result.error) pushGlobalLog({ method: 'generatePositioningCandidate', result });

      positionedParticipants = getPositionedParticipants({
        candidatePositionAssignments,
        participantsWithGroupings,
        policyAttributes,
        idCollections,
      });

      groupedParticipants = groupByDrawPositions(positionedParticipants, drawPositionGroups);
      avoidanceConflicts = getAvoidanceConflicts({
        groupedParticipants,
        isRoundRobin,
      });
      attempts++;
    } else {
      attempts = 20;
    }
  }

  candidatePositionAssignments.forEach((assignment) => {
    if (assignment.bye && assignment.participantId) {
      const error = INVALID_ASSIGNMENT;
      errors.push(error);
    }
    if (assignment.qualifier && assignment.participantId) {
      const error = INVALID_ASSIGNMENT;
      errors.push(error);
    }
  });

  return {
    positionAssignments: candidatePositionAssignments,
    conflicts: avoidanceConflicts.length,
    groupedParticipants,
    errors,
  };
}

/**
 * Groups the positioned participants by the drawPositions that actually meet: first-round pairs in an elimination
 * structure, groups in a round robin. Chunking the positioned list by size paired the wrong seats whenever a seat
 * was missing from it (a qualifier placeholder) or held no first-round match (a fed position), which reported
 * conflicts between participants who never meet and repaired them with needless swaps.
 */
function groupByDrawPositions<T extends { drawPosition: number }>(
  positionedParticipants: T[],
  drawPositionGroups: number[][],
) {
  const byDrawPosition = new Map(positionedParticipants.map((participant) => [participant.drawPosition, participant]));
  return (drawPositionGroups ?? []).map((drawPositions) =>
    drawPositions.map((drawPosition) => byDrawPosition.get(drawPosition)),
  );
}

export function swapAssignedPositions({
  candidatePositionAssignments,
  swapOptions,
  random,
}: {
  candidatePositionAssignments: any;
  swapOptions: any;
  random?: () => number;
}) {
  const swapOption = randomPop(swapOptions, random);
  if (!swapOption) return { error: { message: 'No swap options' } };

  const firstPosition = swapOption.drawPosition;
  const secondPosition = randomPop(swapOption.possibleDrawPositions, random);
  const firstAssignment = candidatePositionAssignments.find(
    (assignment: PositionAssignment) => assignment.drawPosition === firstPosition,
  );
  const secondAssignment =
    candidatePositionAssignments.find((assignment: PositionAssignment) => assignment.drawPosition === secondPosition) ??
    {};

  const updatedFirstAssignmentAttributes = {
    participantId: secondAssignment?.participantId,
    qualifier: secondAssignment?.qualifier,
    bye: secondAssignment?.bye,
  };
  const updatedSecondAssignmentAttributes = {
    participantId: firstAssignment.participantId,
    qualifier: firstAssignment.qualifier,
    bye: firstAssignment.bye,
  };

  Object.assign(firstAssignment, updatedFirstAssignmentAttributes);
  Object.assign(secondAssignment, updatedSecondAssignmentAttributes);

  return { ...SUCCESS };
}
