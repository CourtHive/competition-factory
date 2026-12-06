import type { HydratedMatchUp } from '@Types/hydrated';

import { DOUBLES } from '@Constants/matchUpTypes';

export function getIndividualParticipantIds(matchUp) {
  const { sides, matchUpType }: Pick<HydratedMatchUp, 'sides' | 'matchUpType'> = matchUp ?? {};
  const potentialIndividualParticipantIds = matchUp.potentialParticipants?.length
    ? matchUp.potentialParticipants
        .flat()
        .map((participant: NonNullable<HydratedMatchUp['potentialParticipants']>[number][number]) => {
          return matchUpType === DOUBLES ? (participant?.individualParticipantIds ?? []) : participant.participantId;
        })
        .flat()
        // a qualifier or BYE placeholder has no participantId
        .filter(Boolean)
    : [];
  const enteredIndividualParticipantIds = (sides ?? [])
    .map((side) => {
      return (
        (matchUpType === DOUBLES && (side?.participant?.individualParticipantIds ?? [])) ||
        (side?.participantId && [side.participantId]) ||
        []
      );
    })
    .flat();

  const individualParticipantIds = enteredIndividualParticipantIds.concat(potentialIndividualParticipantIds).flat();

  return {
    individualParticipantIds,
    enteredIndividualParticipantIds,
    potentialIndividualParticipantIds,
  };
}
