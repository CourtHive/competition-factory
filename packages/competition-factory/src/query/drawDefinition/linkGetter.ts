import { isLinkObject, isMalformedRoundLink } from '@Query/drawDefinition/malformedLinks';
import { finishingPositionsOf } from '@Helpers/drawTopology/linkTraversal';
import { decorateResult } from '@Functions/global/decorateResult';
import { requireParams } from '@Helpers/parameters/requireParams';
import { overlap } from '@Tools/arrays';

// constants and types
import { ErrorType, INVALID_VALUES, MISSING_ROUND_NUMBER } from '@Constants/errorConditionConstants';
import { DRAW_DEFINITION, STRUCTURE_ID } from '@Constants/attributeConstants';
import { DrawDefinition, DrawLink } from '@Types/tournamentTypes';
import { WINNER } from '@Constants/drawDefinitionConstants';
import { ResultType } from '@Types/factoryTypes';

type GetRoundLinksArgs = {
  roundNumber?: number;
  structureId: string;
  drawDefinition: DrawDefinition;
};

// Return links which govern movement for a given matchUp either as a source or a target
export function getRoundLinks({
  drawDefinition, // passed automatically by drawEngine
  roundNumber, // optional - filter for only links that apply to roundNumber
  structureId, // structureId within which matchUp occurs
}: GetRoundLinksArgs): any {
  const paramsCheck = requireParams({ drawDefinition, structureId }, [DRAW_DEFINITION, STRUCTURE_ID]);
  if (paramsCheck.error) return paramsCheck;

  const { links }: { links: { source: DrawLink[]; target: DrawLink[] } } = getStructureLinks({
    drawDefinition,
    structureId,
  });

  // without a round number a round-numbered link can be neither kept nor ruled out, so a structure that has one
  // refuses the query rather than silently dropping it; links that carry no round number apply to every round
  const hasNumberedLink =
    links.source.some((link) => link.source?.roundNumber) || links.target.some((link) => link.target?.roundNumber);
  if (roundNumber == null && hasNumberedLink) {
    return decorateResult({
      result: { error: MISSING_ROUND_NUMBER },
      context: { structureId },
      stack: 'getRoundLinks',
    });
  }

  const source = links.source.reduce<DrawLink[]>((source, link) => {
    return !link.source.roundNumber || link.source.roundNumber === roundNumber ? source.concat(link) : source;
  }, []);
  const target = links.target.reduce<DrawLink[]>((target, link) => {
    return !link.target.roundNumber || link.target.roundNumber === roundNumber ? target.concat(link) : target;
  }, []);
  return { links: { source, target } };
}

type GetTargetLinkArgs = {
  finishingPositions?: number[];
  linkCondition?: string;
  linkType?: string;
  source: DrawLink[];
};

/** what `getTargetLink` returns for a WINNER or LOSER link with no source round: an error, never a link */
export type TargetLinkError = ResultType & { error: ErrorType };

export function getTargetLink({
  finishingPositions,
  linkCondition,
  linkType,
  source,
}: GetTargetLinkArgs): DrawLink | TargetLinkError | undefined {
  const result = source.find((link) => {
    if (!isLinkObject(link)) return false; // reported by getDrawInconsistencies (INVALID_LINK), never dereferenced
    const places = finishingPositionsOf(link.source);
    const positionCondition = !places || !finishingPositions || overlap(finishingPositions, places);
    const condition = linkCondition === link.linkCondition;
    return condition && positionCondition && link.linkType === linkType;
  });

  if (result && isMalformedRoundLink(result)) {
    return {
      ...decorateResult({ result: { error: INVALID_VALUES }, stack: 'getTargetLink', context: result }),
      error: INVALID_VALUES,
    };
  }
  return result;
}

/**
 * THE DRAW'S MALFORMED ROUND LINK, if it has one, as the error `positionTargets` would return on meeting it.
 *
 * Asked of the whole draw, not of one matchUp's targets. `positionTargets` meets a malformed link only when a matchUp
 * whose round it governs is directed, and a cascade can direct a participant into any structure a link reaches, so
 * where the cascade will meet one is known only once it has written. A draw with none cannot raise it at all, from
 * `positionTargets` or anything that calls it: nothing that sets a matchUp's outcome writes a link. So an outcome is
 * refused on a draw that has one, before the first write (outcome-pipeline.md § 2 row 21), and every `positionTargets`
 * error after that point is impossible by construction (no mutation relies on rollback).
 *
 * The draw is passed so a link out of a round robin is seen for what it is: it traverses by finishing position
 * (`traversesByFinishingPosition`), labelled `POSITION` or `WINNER`, needs no round, and never refuses the draw.
 */
export function getMalformedRoundLink(drawDefinition?: DrawDefinition): TargetLinkError | undefined {
  // `findIndex`, not `find`: the predicate (malformedLinks.ts) also answers true for an entry that is not an object, and
  // `find` would hand back that `null` itself, which reads as "none" and lets the draw past the gate
  const links: unknown[] = Array.isArray(drawDefinition?.links) ? drawDefinition.links : [];
  const linkIndex = links.findIndex((link) => isMalformedRoundLink(link, drawDefinition));
  if (linkIndex < 0) return undefined;
  const link = links[linkIndex] as DrawLink | null | undefined;
  const context = { structureId: link?.source?.structureId, linkType: link?.linkType, linkIndex };
  return {
    ...decorateResult({
      result: { error: INVALID_VALUES },
      info: isLinkObject(link) ? 'a WINNER or LOSER link has no source roundNumber' : 'an entry of links is not a link',
      stack: 'getMalformedRoundLink',
      context,
    }),
    error: INVALID_VALUES,
  };
}

type GetStructureLinksArgs = {
  roundNumber?: number;
  structureId: string;
  drawDefinition: DrawDefinition;
};

// Returns all links for which a structure is either a source or a target; optionally filter by roundNumber
export function getStructureLinks({
  drawDefinition, //passed automatically by drawEngine
  structureId, // id of structure for which links are desired
  roundNumber, // optional - filter for links to or from specific rounds
}: GetStructureLinksArgs): any {
  const paramsCheck = requireParams({ drawDefinition, structureId }, [DRAW_DEFINITION, STRUCTURE_ID]);
  if (paramsCheck.error) return paramsCheck;
  const links = drawDefinition.links ?? [];
  const structureLinks = links.filter(Boolean).reduce<{ source: DrawLink[]; target: DrawLink[] }>(
    (structureLinks, link) => {
      if (link.source?.structureId === structureId && (!roundNumber || link.source.roundNumber === roundNumber))
        structureLinks.source = structureLinks.source.concat(link);
      if (link.target?.structureId === structureId && (!roundNumber || link.target.roundNumber === roundNumber))
        structureLinks.target = structureLinks.target.concat(link);
      return structureLinks;
    },
    { source: [], target: [] },
  );
  return { links: structureLinks };
}

type GetWinnerLinkRoundNumbersArgs = {
  drawDefinition?: DrawDefinition;
  structureId?: string;
};

/**
 * The roundNumbers of `structureId` that a WINNER link targets.
 *
 * This is the exception that stops `getRoundMatchUps` from calling a round a FEED ROUND when it
 * holds no reserved fed drawPosition. A feed round is a round that receives participants through a
 * link **as well as** from the previous round, and its matchUps pair a FED position with an
 * ADVANCED one; the engine infers it from matchUpsCount equality with the prior round, because a
 * feed round does not halve.
 *
 * `DOUBLE_ELIMINATION`'s Main final does not halve either, and is fed by a **WINNER** link from the
 * Backdraw. It has no reserved fed slot: Main is generated as a feed-in of `drawSize + 1` with
 * `linkFedFinishingRoundNumbers: [1]`, and link-fed positions are subtracted from the local
 * allocation, so the extra matchUp exists and the extra slot does not. The Backdraw winner returns
 * at whichever Main drawPosition they already held. See `documentation/docs/concepts/draw-positions.md`
 * § 4a.
 *
 * MEASURED 2026-09-18 over 111 generated draws — 20 draw types x 9 draw sizes, no BYEs, so a
 * drawPosition held in a round > 1 IS a reserved feed slot — 521 rounds and 1,739 matchUps:
 *
 * | discriminator for "this round holds a reserved fed drawPosition" | misses |
 * |---|---|
 * | matchUpsCount equality alone | 5 — `DOUBLE_ELIMINATION` Main's final, at every draw size |
 * | a LOSER link targets the round | 4 — `FEED_IN` round 2 at every non-power-of-two size. Its reserved positions are held for entrants placed DIRECTLY into a later round — the ones who do not play round 1, seeds among them — so they come from the draw's own entries and the structure has NO links at all |
 * | **count equality AND no WINNER link** | **0** |
 *
 * The LOSER-link row is why this is not simply "derive feedRound from the links": a structure can
 * feed itself. Note also that feed rounds are HOMOGENEOUS — 1,739 of 1,739 matchUps agreed with
 * their round, so this is a round fact and not a per-matchUp one. (Positive control for that
 * counter: the same measurement over draws WITH byes reports 337, because a round-1 bye advances a
 * participant into round 2 at generation.)
 */
export function getWinnerLinkRoundNumbers({ drawDefinition, structureId }: GetWinnerLinkRoundNumbersArgs): number[] {
  if (!drawDefinition?.links?.length || !structureId) return [];
  return drawDefinition.links
    .filter(
      (link) =>
        link?.linkType === WINNER &&
        link?.target?.structureId === structureId &&
        link?.target?.roundNumber !== undefined,
    )
    .map((link) => link.target.roundNumber);
}

/** more than one link feeds this round of the structure */
export function fedBySeveralLinks({
  drawDefinition,
  structureId,
  roundNumber,
}: {
  drawDefinition: DrawDefinition;
  structureId: string;
  roundNumber?: number;
}): boolean {
  const feeding = (drawDefinition.links ?? []).filter(
    (link) => link.target.structureId === structureId && link.target.roundNumber === roundNumber,
  );
  return feeding.length > 1;
}
