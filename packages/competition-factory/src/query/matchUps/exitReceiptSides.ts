import { feederReceiptKey, sideOfWinnerFeederKey } from '@Helpers/drawTopology/feederReceipts';
import { getRoundLinks } from '@Query/drawDefinition/linkGetter';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getTargetMatchUp } from '@Query/matchUps/getTargetMatchUp';
import { findStructure } from '@Acquire/findStructure';

import { TOP_DOWN, BOTTOM_UP, FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, DrawLink, MatchUp, SideExitProvenance, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

function fixedLoserLink(link: DrawLink): boolean {
  return (
    (!link.linkCondition || link.linkCondition === FIRST_MATCHUP) &&
    !!link.target.roundNumber &&
    (link.target.feedProfile === TOP_DOWN || link.target.feedProfile === BOTTOM_UP)
  );
}

function linkedFeeder(key: string): { structureId: string; matchUpId: string } | undefined {
  if (!key.startsWith('["loser",')) return undefined;
  try {
    const parsed: unknown = JSON.parse(key);
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed[0] === 'loser' &&
      typeof parsed[1] === 'string' &&
      parsed[1] &&
      typeof parsed[2] === 'string' &&
      parsed[2] &&
      feederReceiptKey('loser', parsed[1], parsed[2]) === key
    ) {
      return { structureId: parsed[1], matchUpId: parsed[2] };
    }
  } catch {
    // An unrecognised stored key has no verified side.
  }
  return undefined;
}

/** Reuse the link's feed profile and interleave to locate the receiving side. Donor positions belong
 * to the donor structure, and the historical source inside the receipt may be several rounds away. */
function linkedSide(key: string, target: HydratedMatchUp, structure: Structure, drawDefinition: DrawDefinition) {
  const edge = linkedFeeder(key);
  if (!edge || edge.structureId === structure.structureId) return undefined;
  const donorStructure = findStructure({ drawDefinition, structureId: edge.structureId }).structure;
  const donors = matchUpsOf(donorStructure);
  const feeder = donors?.find((matchUp) => matchUp.matchUpId === edge.matchUpId);
  if (
    !feeder?.roundPosition ||
    !feeder.roundNumber ||
    (feeder.loserMatchUpId && feeder.loserMatchUpId !== target.matchUpId)
  )
    return undefined;
  const source: DrawLink[] | undefined = getRoundLinks({
    drawDefinition,
    structureId: edge.structureId,
    roundNumber: feeder.roundNumber,
  }).links?.source;
  // A stored receipt witnesses an admitted FIRST_MATCHUP placement. The general target getter
  // selects unconditional links unless a condition is supplied, which loses this seat on readback.
  const candidates = source?.filter(
    (link) =>
      link?.linkType === 'LOSER' &&
      link.source?.roundNumber === feeder.roundNumber &&
      link.target?.structureId === structure.structureId &&
      link.target.roundNumber === target.roundNumber,
  );
  if (candidates?.length !== 1 || !fixedLoserLink(candidates[0])) return undefined;
  const [link] = candidates;
  const members = matchUpsOf(structure) ?? [];
  const round = members.filter((member) => member.roundNumber === target.roundNumber);
  const withContext = (member: MatchUp): HydratedMatchUp =>
    member.matchUpId === target.matchUpId
      ? target
      : {
          matchUpId: member.matchUpId,
          roundNumber: member.roundNumber,
          roundPosition: member.roundPosition,
          drawPositions: member.drawPositions,
          structureId: structure.structureId,
          eventId: target.eventId,
          tournamentId: target.tournamentId,
          drawId: target.drawId,
        };
  const landing = getTargetMatchUp({
    sourceRoundMatchUpCount: donors?.filter((donor) => donor.roundNumber === feeder.roundNumber).length ?? 0,
    inContextDrawMatchUps: round.map(withContext),
    sourceRoundPosition: feeder.roundPosition,
    targetLink: link,
    drawDefinition,
  });
  if (!landing.matchUp || landing.matchUp.matchUpId !== target.matchUpId) return undefined;
  if (target.roundNumber !== 1 && (!Number.isFinite(landing.targetDrawPosition) || !target.hasFedDrawPosition))
    return undefined;
  const seated = target.sides?.find(
    (s) => !!landing.targetDrawPosition && s.drawPosition === landing.targetDrawPosition,
  );
  if (seated?.sideNumber === 1 || seated?.sideNumber === 2) return seated.sideNumber;
  // Later linked rounds reserve a particular draw position. If that position has no current side, abstain.
  if (target.roundNumber !== 1) return undefined;
  const slot = landing.matchUpDrawPositionIndex;
  return slot === 0 || slot === 1 ? slot + 1 : undefined;
}

/**
 * Project each uniquely resolved receipt onto its current side. Ambiguous receipts keep their stable keys;
 * a query never drops an independently supported exit to make it fit a numeric slot.
 */
export function projectExitReceiptSides(
  target: HydratedMatchUp,
  structure: Structure,
  drawDefinition?: DrawDefinition,
) {
  const stored = target.sideExitProvenance;
  if (!stored || target.structureId !== structure.structureId) return;
  const sides = resolvedFeederKeys(stored, target, structure, drawDefinition);
  if (!sides) return;
  const projected = { ...stored };
  for (const [side, key] of sides) {
    if (!key) continue;
    projected[side] = stored[key];
    delete projected[key];
  }
  target.sideExitProvenance = projected;
}

function resolvedFeederKeys(
  stored: SideExitProvenance,
  target: HydratedMatchUp,
  structure: Structure,
  drawDefinition?: DrawDefinition,
) {
  let sides: Map<number, string | undefined> | undefined;
  for (const key of Object.keys(stored)) {
    let side: number | undefined;
    if (key.startsWith('["winner",')) side = sideOfWinnerFeederKey(key, target, structure, drawDefinition);
    else if (key.startsWith('["loser",') && (target.roundNumber === 1 || target.hasFedDrawPosition) && drawDefinition)
      side = linkedSide(key, target, structure, drawDefinition);
    if (!side || Object.hasOwn(stored, side)) continue;
    sides ??= new Map();
    sides.set(side, sides.has(side) ? undefined : key);
  }
  return sides;
}
