/**
 * Who a matchUp involves, for the scheduling queries that measure people: rest (`getParticipantRest`) and readiness
 * (`getMatchUpReadiness`). One module, so the two cannot disagree about who was on court.
 */

// constants and types
import { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';

/** Individual participantIds on a matchUp — expands doubles/team sides to their members. */
export function individualIds(matchUp: HydratedMatchUp): string[] {
  const ids = new Set<string>();
  for (const side of matchUp.sides ?? []) {
    for (const id of side.participant?.individualParticipantIds ?? []) ids.add(id);
    const sideId = side.participantId ?? side.participant?.participantId;
    // A side's own participantId substitutes for its members only when the
    // members are unknown — otherwise a pair is counted twice, as itself and as
    // its players, and never matches the individuals on another side.
    if (sideId && !side.participant?.individualParticipantIds?.length) ids.add(sideId);
  }
  return [...ids];
}

/**
 * Who a matchUp counts for, as load, rest, overlap or recovery: the individuals in it, except for a TEAM dual.
 *
 * A dual lists its whole squad, but nobody is known to have played it: a player's matches are the lines they
 * played, which are matchUps of their own and count for them. So a dual counts toward no individual's load, is no
 * individual's previous match, and puts no individual on court, whether its lines were played, are under way, are
 * not yet assigned, or its result was entered directly. The one exception keeps what a side has always been when its
 * members are unknown: `individualIds` lets such a side stand for itself by its own participantId, and a dual still
 * counts for that participant.
 */
export function countedIds(matchUp: HydratedMatchUp): string[] {
  if (matchUp.matchUpType !== TEAM && !matchUp.tieMatchUps) return individualIds(matchUp);
  return (matchUp.sides ?? []).flatMap((side) => {
    const sideId = side.participantId ?? side.participant?.participantId;
    return sideId && !side.participant?.individualParticipantIds?.length ? [sideId] : [];
  });
}
