import type { HydratedParticipant, HydratedSide } from '@Types/hydrated';

/**
 * The people on a matchUp's sides: a side whose participant has members (a pair, or a team with its roster) gives its
 * members, so a person's requests hold for every matchUp they can play in; any other side gives its participant.
 */
export function getIndividualParticipants(matchUp?: { sides?: HydratedSide[] }): HydratedParticipant[] {
  const { sides } = matchUp ?? {};
  return (sides ?? []).flatMap((side: HydratedSide) => {
    const participant = side?.participant;
    if (!participant) return [];
    return participant.individualParticipants?.length ? participant.individualParticipants : [participant];
  });
}
