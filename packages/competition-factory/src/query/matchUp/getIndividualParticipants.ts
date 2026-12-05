import type { HydratedSide } from '@Types/hydrated';
import { DOUBLES } from '@Constants/matchUpTypes';

export function getIndividualParticipants(matchUp) {
  const { sides, matchUpType } = matchUp ?? {};
  return (sides ?? [])
    .map((side: HydratedSide) => {
      return (
        // TODO(B10): A roster member blocks a doubles slot but is missed on a team side with the same members.
        (matchUpType === DOUBLES && (side?.participant?.individualParticipants ?? [])) ||
        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a missing or falsy participant contributes an empty list
        (side?.participant && [side.participant]) ||
        []
      );
    })
    .flat();
}
