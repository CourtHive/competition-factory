import { feederReceiptKey, sideOfFedSeatKey, sideOfWinnerFeederKey } from '@Helpers/drawTopology/feederReceipts';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getDrawPositionSides } from '@Query/matchUps/getDrawPositionSides';
import { getTargetMatchUp } from '@Query/matchUps/getTargetMatchUp';
import { getRoundLinks } from '@Query/drawDefinition/linkGetter';
import { findStructure } from '@Acquire/findStructure';

import type { DrawDefinition, DrawLink, MatchUp, SideExitProvenance, Structure } from '@Types/tournamentTypes';
import { WINNER, LOSER, TOP_DOWN, BOTTOM_UP, FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';

function fixedLoserLink(link: DrawLink | undefined, witnessed: boolean): boolean {
  return (
    !!link &&
    link.linkType === 'LOSER' &&
    (!link.linkCondition || (witnessed && link.linkCondition === FIRST_MATCHUP)) &&
    !!link.target.roundNumber &&
    (link.target.feedProfile === TOP_DOWN || link.target.feedProfile === BOTTOM_UP)
  );
}

export type DirectLoserSeat = { sideNumber: 1 | 2; matchUpId: string; key: string };

/** A side number as the literal a seat carries; anything else is no seat. */
export function seatSide(sideNumber?: number): 1 | 2 | undefined {
  if (sideNumber === 1) return 1;
  if (sideNumber === 2) return 2;
  return undefined;
}

/** A FIRST_MATCHUP link chooses whether the loser arrives. Once a placement is admitted (or its receipt
 * stored), the fixed link still identifies the seat. Geometry alone cannot establish a historical arrival. */
export function directLoserSeat(
  feeder?: HydratedMatchUp,
  target?: HydratedMatchUp,
  link?: DrawLink,
  drawPosition?: number,
  witnessed = false,
): DirectLoserSeat | undefined {
  if (!feeder || !target || !link || !drawPosition || !fixedLoserLink(link, witnessed)) return undefined;
  if (
    target.roundNumber !== link.target.roundNumber ||
    (target.roundNumber !== 1 && !target.hasFedDrawPosition) ||
    feeder.structureId === target.structureId ||
    link.source.structureId !== feeder.structureId ||
    link.source.roundNumber !== feeder.roundNumber ||
    link.target.structureId !== target.structureId ||
    !target.drawPositions?.includes(drawPosition) ||
    feeder.loserMatchUpId !== target.matchUpId
  )
    return undefined;
  const sides = target.sides?.filter((side) => side.drawPosition === drawPosition);
  const sideNumber = sides?.length === 1 ? seatSide(sides[0].sideNumber) : undefined;
  if (!sideNumber) return undefined;
  if (target.sides?.some((side) => side.sideNumber === sideNumber && side.drawPosition !== drawPosition))
    return undefined;
  if (
    target.roundNumber !== 1 &&
    (sideNumber !== 1 || drawPosition !== Math.min(...target.drawPositions.filter(Boolean)))
  )
    return undefined;
  return {
    sideNumber,
    matchUpId: target.matchUpId,
    key: feederReceiptKey('loser', feeder.structureId, feeder.matchUpId),
  };
}

export function keyDirectLoserReceipt(
  provenance: SideExitProvenance | undefined,
  seat: DirectLoserSeat | undefined,
  receiverId: string,
  sideNumber?: number,
) {
  if (!seat || seat.matchUpId !== receiverId || !sideNumber || seat.sideNumber !== sideNumber) return provenance;
  const entry = provenance?.[sideNumber];
  if (!entry) return provenance;
  const current = { ...provenance, [seat.key]: entry };
  delete current[sideNumber];
  return current;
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
  if (candidates?.length !== 1 || !fixedLoserLink(candidates[0], true)) return undefined;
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

// First-round matches in separate structures can share an initial
// destination. A position number in a feeder belongs to that structure.
// Recover each incoming edge from its own player and the receiving seats.
export type LinkedRoundFeed = {
  key: string;
  loser: boolean;
  feeder: MatchUp;
  player?: string;
  position?: number;
};

function roundFeed(
  draw: DrawDefinition,
  structure: Structure,
  target: MatchUp,
  link: DrawLink,
): LinkedRoundFeed | undefined {
  const { linkType, source } = link;
  if (
    (linkType !== WINNER && linkType !== LOSER) ||
    link.linkCondition ||
    source.structureId === structure.structureId ||
    source.roundNumber !== 1 ||
    link.target.roundNumber !== 1 ||
    link.target.feedProfile !== TOP_DOWN ||
    link.target.positionInterleave ||
    link.target.groupedOrder?.length
  )
    return;
  const from = draw.structures?.find((s) => s.structureId === source.structureId);
  const matches = matchUpsOf(from);
  const feeder = matches?.[0];
  const loser = linkType === LOSER;
  if (
    !from ||
    matches?.length !== 1 ||
    !feeder ||
    feeder.roundNumber !== 1 ||
    (loser ? feeder.loserMatchUpId : feeder.winnerMatchUpId) !== target.matchUpId ||
    feeder.drawPositions?.length !== 2
  )
    return;
  const key = feederReceiptKey(loser ? 'loser' : 'winner', from.structureId, feeder.matchUpId);
  const places = feeder.drawPositions
    .toSorted((a, b) => (a ?? 0) - (b ?? 0))
    .map((p) => positionAssignmentsOf(from)?.find((s) => s.drawPosition === p));
  const side = feeder.winningSide;
  const placed = side ? places[loser ? 2 - side : side - 1]?.participantId : undefined;
  const player =
    !side && !loser && feeder.matchUpStatus === BYE ? places.find((s) => s?.participantId)?.participantId : placed;
  const occupied = positionAssignmentsOf(structure)?.find((s) =>
    player ? s.participantId === player : loser && s.byeFromPropagation,
  );
  return { key, loser, feeder, player, position: occupied?.drawPosition };
}

export function linkedRoundFeeds(draw: DrawDefinition, structure: Structure) {
  const members = matchUpsOf(structure);
  const target = members?.[0];
  if (
    members?.length !== 1 ||
    !target ||
    target.roundNumber !== 1 ||
    target.matchUpType === TEAM ||
    structure.matchUpType === TEAM ||
    positionAssignmentsOf(structure)?.length !== 2
  )
    return;
  const links = draw.links?.filter((link) => link.target.structureId === structure.structureId);
  if (links?.length !== 2 || links[0].source.structureId === links[1].source.structureId) return;
  const a = roundFeed(draw, structure, target, links[0]);
  const b = roundFeed(draw, structure, target, links[1]);
  return a && b ? [a, b] : undefined;
}

export function unearnedLinkedSeats(draw: DrawDefinition, structure: Structure) {
  const feeds = linkedRoundFeeds(draw, structure);
  if (!feeds) return;
  return positionAssignmentsOf(structure)?.filter(
    (seat) => seat.participantId && !feeds.some((feed) => feed.player === seat.participantId),
  );
}

function linkedRoundSides(target: HydratedMatchUp, structure: Structure, draw: DrawDefinition) {
  const feeds = linkedRoundFeeds(draw, structure);
  if (!feeds) return;
  const [a, b] = feeds;
  const side = (position?: number) => position && target.sides?.find((s) => s.drawPosition === position)?.sideNumber;
  const first = side(a.position),
    second = side(b.position);
  if (first && second && first === second) return;
  const placed = first || (second ? 3 - second : 1);
  return new Map([
    [a.key, placed],
    [b.key, 3 - placed],
  ]);
}

function resolvedFeederKeys(
  stored: SideExitProvenance,
  target: HydratedMatchUp,
  structure: Structure,
  drawDefinition?: DrawDefinition,
) {
  let sides: Map<number, string | undefined> | undefined;
  const paired = drawDefinition && target.roundNumber === 1 && linkedRoundSides(target, structure, drawDefinition);
  for (const key of Object.keys(stored)) {
    let side: number | undefined = paired ? paired.get(key) : undefined;
    if (!side) {
      if (key.startsWith('["winner",')) side = sideOfWinnerFeederKey(key, target, structure, drawDefinition);
      else if (key.startsWith('["fed",')) side = sideOfFedSeatKey(key, target, structure);
      else if (key.startsWith('["loser",') && (target.roundNumber === 1 || target.hasFedDrawPosition) && drawDefinition)
        side = linkedSide(key, target, structure, drawDefinition);
    }
    if (!side || Object.hasOwn(stored, side)) continue;
    sides ??= new Map();
    sides.set(side, sides.has(side) ? undefined : key);
  }
  return sides;
}

/** Identify the original store key for one current side, preserving unverified entries and collisions. */
export function currentReceiptKey(
  stored: MatchUp,
  view: HydratedMatchUp,
  drawDefinition: DrawDefinition,
  side: number,
) {
  const provenance = stored.sideExitProvenance;
  if (!provenance || stored.matchUpId !== view.matchUpId) return undefined;
  if (Object.hasOwn(provenance, side)) return String(side);
  const structure = findStructure({ drawDefinition, structureId: view.structureId }).structure;
  if (!structure) return undefined;
  const target = receiptReceiver(stored, view, drawDefinition);
  return resolvedFeederKeys(provenance, target, structure, drawDefinition)?.get(side);
}

export function receiptReceiver(stored: MatchUp, view: HydratedMatchUp, drawDefinition: DrawDefinition) {
  const positions = (stored.drawPositions ?? []).filter((value): value is number => !!value);
  // With both positions the lower one is side 1. A lone position gets its side from the current round.
  const sides =
    positions.length === 2
      ? positions.sort((a, b) => a - b).map((drawPosition, i) => ({ drawPosition, sideNumber: i + 1 }))
      : getDrawPositionSides({ matchUp: stored, structureId: view.structureId, asGiven: true, drawDefinition });
  return { ...view, drawPositions: stored.drawPositions, sides };
}

/** Re-read the stored receipts on the receiver's current sides. A retained view may predate the latest write. */
export function currentSideReceipts(
  stored: MatchUp | undefined,
  view?: HydratedMatchUp,
  drawDefinition?: DrawDefinition,
) {
  const provenance = stored?.sideExitProvenance;
  if (
    !provenance ||
    !view ||
    !drawDefinition ||
    view.matchUpId !== stored.matchUpId ||
    !Object.keys(provenance).some((key) => key.startsWith('["'))
  )
    return provenance;
  const structure = findStructure({ drawDefinition, structureId: view.structureId }).structure;
  if (!structure) return provenance;
  const target = { ...receiptReceiver(stored, view, drawDefinition), sideExitProvenance: provenance };
  projectExitReceiptSides(target, structure, drawDefinition);
  return target.sideExitProvenance;
}
