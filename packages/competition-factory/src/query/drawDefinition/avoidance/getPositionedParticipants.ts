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
    // TODO(B10): An empty seat looks up the literal participant ID "undefined" in this object.
    const participant = mappedParticipants[assignment.participantId];
    const { values } = extractAttributeValues({
      participants: participantsWithGroupings,
      policyAttributes,
      idCollections,
      participant,
    });
    return { ...assignment, values };
  });
}
