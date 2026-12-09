import { extractAttributeValues } from '@Query/participants/getAttributeGrouping';

import type { PositionAssignment } from '@Types/tournamentTypes';
import type { HydratedParticipant } from '@Types/hydrated';
import type { PolicyAttribute } from '@Types/policyShapes';
import type { IdCollections } from '@Types/factoryTypes';

export function getPositionedParticipants({
  candidatePositionAssignments,
  participantsWithGroupings,
  policyAttributes,
  idCollections,
}: {
  candidatePositionAssignments: PositionAssignment[];
  participantsWithGroupings: HydratedParticipant[];
  policyAttributes?: PolicyAttribute[];
  idCollections?: Partial<IdCollections>;
}) {
  const mappedParticipants = Object.assign(
    {},
    ...participantsWithGroupings.map((participant: HydratedParticipant) => ({
      [participant.participantId]: participant,
    })),
  );

  return candidatePositionAssignments.map((assignment) => {
    // an empty seat has no participant: looking it up by key would read `mappedParticipants['undefined']`, which a
    // participant without a participantId occupies, and give the empty seat that participant's values
    const participant = assignment.participantId ? mappedParticipants[assignment.participantId] : undefined;
    const { values } = extractAttributeValues({
      participants: participantsWithGroupings,
      policyAttributes,
      // each collection is read as optional (`idCollections?.[directive] ?? []`): a partial map is a whole one to it
      idCollections: idCollections as IdCollections | undefined,
      participant,
    });
    return { ...assignment, values };
  });
}
