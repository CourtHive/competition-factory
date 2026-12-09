import type { HydratedMatchUp } from '@Types/hydrated';

import { DOUBLES } from '@Constants/matchUpTypes';

export function getIndividualParticipantIds(
  matchUp: Pick<HydratedMatchUp, 'sides' | 'potentialParticipants'> & { matchUpType?: string },
) {
  const { sides, matchUpType }: typeof matchUp = matchUp ?? {};
  const potentialIndividualParticipantIds = matchUp.potentialParticipants?.length
    ? matchUp.potentialParticipants
        .flat()
        .map((participant: NonNullable<HydratedMatchUp['potentialParticipants']>[number][number]) => {
          return matchUpType === DOUBLES ? (participant?.individualParticipantIds ?? []) : participant.participantId;
        })
        .flat()
        // a qualifier or BYE placeholder has no participantId
        .filter((participantId): participantId is string => Boolean(participantId))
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
