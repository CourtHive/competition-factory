import type { CollectionAssignment, TeamCompetitor } from '@Types/tournamentTypes';
import type { LineUp, Substitution } from '@Types/factoryTypes';

type GetCollectionPositionAssignmentsArgs = {
  // a tie matchUp's position and collection: optional on a stored matchUp, and then no assignment matches
  collectionPosition?: number;
  collectionId?: string;
  lineUp?: LineUp;
};

type PositionAssignment = CollectionAssignment & { participantId: string };

export function getCollectionPositionAssignments({
  collectionPosition,
  collectionId,
  lineUp,
}: GetCollectionPositionAssignmentsArgs): {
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
      .filter((assignment): assignment is PositionAssignment => Boolean(assignment));

    // A substitution records its order: one more than the highest order already recorded at the position.
    // A stored substitution without one is given the next order in line-up sequence, so it follows every
    // recorded assignment; an assignment that is not a substitution and has no order sorts first.
    let nextOrder = positionAssignments.reduce(
      (max: number, assignment) => Math.max(max, assignment.substitutionOrder ?? 0),
      0,
    );
    const competitorAssignments = positionAssignments
      .map((assignment): PositionAssignment => {
        if (assignment.substitutionOrder != null || !assignment.previousParticipantId) return assignment;
        nextOrder += 1;
        return { ...assignment, substitutionOrder: nextOrder };
      })
      .sort((a, b) => (a.substitutionOrder ?? -1) - (b.substitutionOrder ?? -1));

    for (const competitorAssignment of competitorAssignments) {
      const { participantId, previousParticipantId, substitutionOrder } = competitorAssignment;
      if (assignedParticipantIds.includes(participantId)) continue;
      if (previousParticipantId)
        substitutions.push({
          previousParticipantId,
          // every substitution (an assignment with a previousParticipantId) was given an order above
          substitutionOrder: substitutionOrder as number,
          participantId,
        });
      assignedParticipantIds = assignedParticipantIds.filter((id) => id !== previousParticipantId);
      assignedParticipantIds.push(participantId);
    }
  }

  return { assignedParticipantIds, substitutions };
}
