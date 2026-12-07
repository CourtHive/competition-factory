import type { CollectionAssignment, TeamCompetitor } from '@Types/tournamentTypes';
import type { Substitution } from '@Types/factoryTypes';

export function getCollectionPositionAssignments({ collectionPosition, collectionId, lineUp }): {
  assignedParticipantIds: string[];
  substitutions: Substitution[];
} {
  let assignedParticipantIds: string[] = [];
  const substitutions: Substitution[] = [];

  if (lineUp) {
    const positionAssignments = lineUp
      .map((teamCompetitor: TeamCompetitor) => {
        const { collectionAssignments, participantId } = teamCompetitor;
        const assignment = collectionAssignments?.find(
          (assignment) =>
            assignment.collectionPosition === collectionPosition && assignment.collectionId === collectionId,
        );
        return assignment && { participantId, ...assignment };
      })
      .filter(Boolean);

    // A substitution records its order: one more than the highest order already recorded at the position.
    // A stored substitution without one is given the next order in line-up sequence, so it follows every
    // recorded assignment; an assignment that is not a substitution and has no order sorts first.
    let nextOrder = positionAssignments.reduce(
      (max: number, assignment: CollectionAssignment) => Math.max(max, assignment.substitutionOrder ?? 0),
      0,
    );
    const competitorAssignments = positionAssignments
      .map((assignment: CollectionAssignment & { participantId: string }) => {
        if (assignment.substitutionOrder != null || !assignment.previousParticipantId) return assignment;
        nextOrder += 1;
        return { ...assignment, substitutionOrder: nextOrder };
      })
      .sort(
        (a: CollectionAssignment, b: CollectionAssignment) => (a.substitutionOrder ?? -1) - (b.substitutionOrder ?? -1),
      );

    for (const competitorAssignment of competitorAssignments) {
      const { participantId, previousParticipantId, substitutionOrder } = competitorAssignment;
      if (assignedParticipantIds.includes(participantId)) continue;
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
