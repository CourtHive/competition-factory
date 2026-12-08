import { extractAttributeValues } from '@Query/participants/getAttributeGrouping';

import type { HydratedParticipant } from '@Types/hydrated';

export function getPositionedParticipants({
  candidatePositionAssignments,
  participantsWithGroupings,
  policyAttributes,
  idCollections,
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
      idCollections,
      participant,
    });
    return { ...assignment, values };
  });
}
