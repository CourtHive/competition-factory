import type { CollectionAssignment, TeamCompetitor } from '@Types/tournamentTypes';
import type { Substitution } from '@Types/factoryTypes';

export function getCollectionPositionAssignments({ collectionPosition, collectionId, lineUp }): {
  assignedParticipantIds: string[];
  substitutions: Substitution[];
} {
  let assignedParticipantIds: string[] = [];
  const substitutions: Substitution[] = [];

  if (lineUp) {
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- only an absent order sorts as -1
    const getOrderValue = (order?: number) => (order === undefined ? -1 : order);
    const competitorAssignments = lineUp
      .map((teamCompetitor: TeamCompetitor) => {
        const { collectionAssignments, participantId } = teamCompetitor;
        const assignment = collectionAssignments?.find(
          (assignment) =>
            assignment.collectionPosition === collectionPosition && assignment.collectionId === collectionId,
        );
        return assignment && { participantId, ...assignment };
      })
      .filter(Boolean)
      .sort(
        (a: CollectionAssignment, b: CollectionAssignment) =>
          getOrderValue(a.substitutionOrder) - getOrderValue(b.substitutionOrder),
      );

    for (const competitorAssignment of competitorAssignments) {
      const { participantId, previousParticipantId, substitutionOrder } = competitorAssignment;
      if (assignedParticipantIds.includes(participantId)) continue;
      // TODO(B10): A stored substitution can omit its order, although Substitution declares it as a number.
      if (previousParticipantId)
        substitutions.push({
          previousParticipantId,
          substitutionOrder,
          participantId,
        });
      assignedParticipantIds = assignedParticipantIds.filter((id) => id !== previousParticipantId);
      assignedParticipantIds.push(participantId);
    }
  }

  return { assignedParticipantIds, substitutions };
}
