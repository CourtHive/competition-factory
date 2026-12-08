import { getCollectionPositionAssignments } from '@Query/hierarchical/tieFormats/getCollectionPositionAssignments';
import { unique } from '@Tools/arrays';

// types
import type { CollectionAssignment } from '@Types/tournamentTypes';
import type { LineUp } from '@Types/factoryTypes';

export function removeLineUpSubstitutions({ lineUp }: { lineUp: LineUp }) {
  if (!Array.isArray(lineUp)) return;

  const participantAssignments: Record<string, CollectionAssignment[]> = {};

  const permutations = unique(
    lineUp
      .flatMap(({ collectionAssignments }) =>
        collectionAssignments?.map(({ collectionId, collectionPosition }) =>
          [collectionId, collectionPosition].join('|'),
        ),
      )
      .filter(Boolean),
  ) as string[];

  permutations.forEach((permutation) => {
    const [collectionId, position] = permutation.split('|');
    const collectionPosition = parseInt(position);
    const { assignedParticipantIds } = getCollectionPositionAssignments({
      collectionPosition,
      collectionId,
      lineUp,
    });

    assignedParticipantIds.forEach((participantId) => {
      if (!participantAssignments[participantId]) participantAssignments[participantId] = [];
      participantAssignments[participantId].push({
        collectionId,
        collectionPosition,
      });
    });
  });

  return Object.keys(participantAssignments).map((participantId) => ({
    participantId,
    collectionAssignments: participantAssignments[participantId],
  }));
}
