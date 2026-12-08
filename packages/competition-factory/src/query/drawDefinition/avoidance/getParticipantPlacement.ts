import { organizeDrawPositionOptions } from './organizeDrawPositionOptions';
import { getUnplacedParticipantIds } from './getUnplacedParticipantIds';
import { getParticipantGroups } from './analyzeDrawPositions';
import { getNextParticipantId } from './getNextParticipantId';
import { getUnfilledPositions } from './getUnfilledPositions';
import { randomPop } from '@Tools/arrays';

// types
import { PositionAssignment } from '@Types/tournamentTypes';

type GetParticipantPlacementArgs = {
  candidatePositionAssignments: PositionAssignment[];
  participantIdGroups?: { [key: string]: string[] };
  drawPositionGroups: number[][]; // drawPositions paird with their initial round opponent drawPosition
  allGroups: Record<string, string[]>; // map of values and participantIds which have those values
  unseededParticipantIds: string[];
  drawPositionChunks: number[][][]; // drawPositions grouped by round starting with the final round
  pairedPriority?: boolean; // flag whether to prioritize positions which already have one opponent placed
  groupKey?: string;
  random?: () => number;
};

export function getParticipantPlacement({
  candidatePositionAssignments,
  unseededParticipantIds,
  participantIdGroups,
  drawPositionChunks,
  drawPositionGroups,
  pairedPriority,
  allGroups,
  groupKey,
  random,
}: GetParticipantPlacementArgs) {
  const largestGroupSize = drawPositionGroups.reduce((largest, group) => {
    return group.length > largest ? group.length : largest;
  }, 0);
  const useSpecifiedGroupKey = largestGroupSize <= 2;

  const targetParticipantIds = getUnplacedParticipantIds({
    positionAssignments: candidatePositionAssignments,
    participantIds: unseededParticipantIds,
  });

  const unfilledPositions = getUnfilledPositions({
    positionAssignments: candidatePositionAssignments,
    drawPositionGroups,
  });

  const { participantId: selectedParticipantId, groupKey: newGroupKey } = getNextParticipantId({
    targetParticipantIds,
    useSpecifiedGroupKey,
    allGroups,
    groupKey,
    random,
  });

  const selectedParticipantGroups = getParticipantGroups({
    participantId: selectedParticipantId,
    allGroups,
  });

  const drawPositionOptions = organizeDrawPositionOptions({
    positionAssignments: candidatePositionAssignments,
    // Elimination draws (two-position groups) take the whole-section analysis named for round robins: a section is
    // open to a group only when no member of the group is already in it, which is the "divide the draw into sections"
    // separation the avoidance policy documents. The pairwise (first-round opponent) analysis separates far less.
    isRoundRobin: useSpecifiedGroupKey,
    selectedParticipantGroups,
    participantIdGroups,
    drawPositionChunks,
    unfilledPositions,
  });
  const { unassigned, unpaired, pairedNoConflict } = drawPositionOptions;

  // the first element of each options array represents the greatest possible round separation
  const pnc = pairedNoConflict?.length ? pairedNoConflict[0] : undefined;
  const up = unpaired?.length ? unpaired[0] : undefined;
  const desiredOptions = pairedPriority && pnc ? pnc : up;
  const fallbackOptions = pairedPriority ? up : pnc;

  const usable = (options?: number[][]) => (options?.length ? options : undefined);
  const prioritizedOptions = usable(desiredOptions) ?? usable(fallbackOptions);

  let targetDrawPosition;
  if (prioritizedOptions?.length) {
    const section = randomPop(prioritizedOptions, random);
    targetDrawPosition = randomPop(section, random);
  } else {
    const section = randomPop(unassigned[0], random);
    targetDrawPosition = randomPop(section, random);
  }

  return { newGroupKey, selectedParticipantId, targetDrawPosition };
}
