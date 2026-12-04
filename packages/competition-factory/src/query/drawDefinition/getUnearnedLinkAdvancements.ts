import { traversesByFinishingPosition } from '@Helpers/drawTopology/linkTraversal';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, RoundDrawLink } from '@Types/tournamentTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

export type UnearnedLinkAdvancement = {
  sourceMatchUp: HydratedMatchUp;
  targetMatchUp: HydratedMatchUp;
  participantId: string;
  link: RoundDrawLink;
};

/**
 * Participants standing across a round link although the source-round matchUp they play in has no result.
 *
 * Crossing a WINNER or LOSER link out of a round means that round's matchUp was decided. Rooted at the SOURCE, not
 * the target: a target round can hold participants the link alone does not explain (a double-elimination Decider
 * seats both finalists, a lucky loser takes a qualifier's place), but nobody playing a matchUp that has no result
 * can have crossed a link out of it. A matchUp holding a BYE advanced its occupant structurally and is not
 * undecided. A double exit is undecided for a WINNER link (it advances nobody) and is left out for a LOSER link,
 * whose handling of a double exit belongs to the exit cascade.
 *
 * The matchUp asked is the one the participant plays LAST in the source structure at or before the link's source
 * round, not only one in the source round itself. Somebody whose furthest matchUp there is an earlier round with no
 * result has not reached the source round at all, so cannot have crossed out of it. A DOUBLE_ELIMINATION Backdraw
 * finalist carried into the Main final through BYEs, whose BYEs were then withdrawn (a Main double exit corrected to
 * a played result), stands in Backdraw round 1 again with no result there; reading the source round only, they were
 * left in the Main final and the draw read clean (found by randomized testing).
 *
 * The one predicate behind both the ADVANCED_ACROSS_LINK_FROM_UNDECIDED inconsistency and the settle that releases
 * what it finds (`reconcileLinkAdvancements`), so the two cannot disagree about what is unearned.
 */
export function getUnearnedLinkAdvancements({
  inContextDrawMatchUps,
  drawDefinition,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
}): UnearnedLinkAdvancement[] {
  const found: UnearnedLinkAdvancement[] = [];
  const seen = new Set<string>();
  for (const link of drawDefinition.links ?? []) {
    // a link out of a round robin carries finishers, not round winners, whatever its label
    if (link.linkType === 'POSITION' || traversesByFinishingPosition(link, drawDefinition) || !link.source.roundNumber)
      continue;
    for (const [sourceMatchUp, playing] of lastPlayedUndecided({
      link: link as RoundDrawLink,
      inContextDrawMatchUps,
    })) {
      found.push(...acrossLink({ link: link as RoundDrawLink, sourceMatchUp, playing, inContextDrawMatchUps, seen }));
    }
  }
  return found;
}

/**
 * The source structure's matchUps, at or before the link's source round, that have no result, each with the
 * participants for whom it is the furthest they have reached there.
 */
function lastPlayedUndecided({
  inContextDrawMatchUps,
  link,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  link: RoundDrawLink;
}): Map<HydratedMatchUp, Set<string>> {
  const sourceRounds = inContextDrawMatchUps.filter(
    (matchUp) =>
      !matchUp.collectionId &&
      matchUp.structureId === link.source.structureId &&
      (matchUp.roundNumber ?? 0) <= link.source.roundNumber,
  );
  const furthest = new Map<string, HydratedMatchUp>();
  for (const matchUp of sourceRounds) {
    for (const side of matchUp.sides ?? []) {
      const participantId = side?.participantId;
      if (!participantId) continue;
      const held = furthest.get(participantId);
      if (!held || (held.roundNumber ?? 0) < (matchUp.roundNumber ?? 0)) furthest.set(participantId, matchUp);
    }
  }
  const undecided = new Map<HydratedMatchUp, Set<string>>();
  for (const [participantId, matchUp] of furthest) {
    const decided =
      !!matchUp.winningSide ||
      matchUp.matchUpStatus === BYE ||
      (link.linkType === 'LOSER' && isDoubleExit(matchUp.matchUpStatus));
    if (decided) continue;
    const playing = undecided.get(matchUp) ?? new Set<string>();
    undecided.set(matchUp, playing.add(participantId));
  }
  return undecided;
}

/** Those `playing` the source matchUp who stand in the link's target structure, at or after its target round. */
function acrossLink({
  inContextDrawMatchUps,
  sourceMatchUp,
  playing,
  link,
  seen,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  sourceMatchUp: HydratedMatchUp;
  playing: Set<string>;
  link: RoundDrawLink;
  seen: Set<string>;
}): UnearnedLinkAdvancement[] {
  const found: UnearnedLinkAdvancement[] = [];
  for (const targetMatchUp of inContextDrawMatchUps) {
    if (targetMatchUp.collectionId || targetMatchUp.structureId !== link.target.structureId) continue;
    if ((targetMatchUp.roundNumber ?? 0) < link.target.roundNumber) continue;
    for (const side of targetMatchUp.sides ?? []) {
      const participantId = side?.participantId;
      const key = `${targetMatchUp.matchUpId}|${participantId}`;
      if (!participantId || !playing.has(participantId) || seen.has(key)) continue;
      seen.add(key);
      found.push({ link, sourceMatchUp, targetMatchUp, participantId });
    }
  }
  return found;
}
