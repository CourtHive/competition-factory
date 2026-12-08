import { getTeamLineUp } from '@Query/drawDefinition/getTeamLineUp';

// constants and types
import type { CollectionAssignment, DrawDefinition, Side } from '@Types/tournamentTypes';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { LineUp } from '@Types/factoryTypes';

export function removeCollectionAssignments({
  collectionPosition,
  teamParticipantId,
  dualMatchUpSide,
  drawDefinition,
  participantIds,
  collectionId,
}: {
  collectionPosition?: number;
  teamParticipantId?: string;
  dualMatchUpSide?: Side;
  drawDefinition?: DrawDefinition;
  participantIds?: string[];
  collectionId?: string;
}) {
  if (!collectionId || !collectionPosition || !Array.isArray(participantIds))
    return {
      modifiedLineUp: dualMatchUpSide?.lineUp ?? [],
      error: INVALID_VALUES,
    };

  const lineUp: LineUp | undefined =
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy stored line-up falls back to the draw
    dualMatchUpSide?.lineUp ||
    getTeamLineUp({
      participantId: teamParticipantId,
      drawDefinition,
    })?.lineUp;

  const previousParticipantIds: string[] = [];
  const assignmentsRemoved: (CollectionAssignment & { participantId: string })[] = [];

  const modifiedLineUp =
    lineUp
      ?.map((teamCompetitor) => {
        // don't modify an individual team competitor unless it appears in participantIds
        if (!participantIds.includes(teamCompetitor.participantId)) {
          return teamCompetitor;
        }

        const collectionAssignments = teamCompetitor.collectionAssignments?.filter((assignment) => {
          const target =
            assignment.collectionId === collectionId && assignment.collectionPosition === collectionPosition;
          if (target) {
            if (assignment.previousParticipantId) {
              previousParticipantIds.push(assignment.previousParticipantId);
            }
            assignmentsRemoved.push({
              participantId: teamCompetitor.participantId,
              ...assignment,
            });
          }
          return !target;
        });
        return {
          participantId: teamCompetitor.participantId,
          collectionAssignments,
        };
      })
      .filter(Boolean) ?? [];

  return { modifiedLineUp, assignmentsRemoved, previousParticipantIds };
}
