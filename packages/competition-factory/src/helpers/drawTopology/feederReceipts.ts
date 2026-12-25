import { COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { matchUpsOf, structuresOf } from './structureMembers';
import { winnerFeedWidth } from './winnerFeedWidth';

import type { DrawDefinition, MatchUp, SideExitProvenance, Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

export function hasPositionalReceipts(matchUp?: MatchUp): boolean {
  const provenance = matchUp?.sideExitProvenance;
  return !!provenance && (Object.hasOwn(provenance, '1') || Object.hasOwn(provenance, '2'));
}

/** Stored on the receiving matchUp. The donor edge identifies the seat even after its draw position leaves. */
export function feederReceiptKey(kind: 'winner' | 'loser', structureId: string, feederId: string): string {
  return JSON.stringify([kind, structureId, feederId]);
}

/**
 * A FED SEAT has no feeder: its participant is placed directly into a later round (FEED_IN), so no donor edge can
 * name it. The seat is its draw position, which stays in the receiving matchUp, so the position is the key.
 */
export function fedSeatReceiptKey(structureId: string, drawPosition: number): string {
  return JSON.stringify(['fed', structureId, drawPosition]);
}

/**
 * The key a director's exit is recorded under on its own matchUp: the feeder that delivered the exiting participant, as
 * every receipt is keyed; a fed seat (FEED_IN) has no feeder and is keyed by its draw position, which stays in the
 * matchUp; a first-round seat has neither and is keyed by its side.
 */
export function recordedExitReceiptKey(
  inContextDrawMatchUps: HydratedMatchUp[],
  matchUpId: string,
  exitingSideNumber: number,
): string {
  const view = inContextDrawMatchUps.find((m) => m.matchUpId === matchUpId);
  const exitingPosition = view?.sides?.find((side) => side.sideNumber === exitingSideNumber)?.drawPosition;
  const winnerFeeder = inContextDrawMatchUps.find(
    (m) =>
      m.winnerMatchUpId === matchUpId &&
      m.structureId === view?.structureId &&
      !!exitingPosition &&
      m.drawPositions?.includes(exitingPosition),
  );
  const loserFeeder = winnerFeeder ? undefined : inContextDrawMatchUps.find((m) => m.loserMatchUpId === matchUpId);
  const feeder = winnerFeeder ?? loserFeeder;
  if (feeder) return feederReceiptKey(winnerFeeder ? 'winner' : 'loser', feeder.structureId, feeder.matchUpId);
  const fedSeat = view?.hasFedDrawPosition && exitingPosition && view.structureId;
  return fedSeat ? fedSeatReceiptKey(fedSeat, exitingPosition) : String(exitingSideNumber);
}

/** The current side of a fed seat's receipt: the side holding its draw position, which no feeder in the structure delivers. */
export function sideOfFedSeatKey(key: string, target: HydratedMatchUp, structure: Structure): number | undefined {
  if (target.structureId !== structure.structureId) return undefined;
  const drawPosition = fedSeatPosition(key, structure.structureId);
  if (!drawPosition || !target.drawPositions?.includes(drawPosition)) return undefined;
  const delivered = matchUpsOf(structure)?.some(
    (m) => m.winnerMatchUpId === target.matchUpId && m.drawPositions?.includes(drawPosition),
  );
  if (delivered) return undefined;
  const sides = target.sides?.filter((side) => side.drawPosition === drawPosition);
  const sideNumber = sides?.length === 1 ? sides[0].sideNumber : undefined;
  return sideNumber === 1 || sideNumber === 2 ? sideNumber : undefined;
}

function fedSeatPosition(key: string, structureId: string): number | undefined {
  if (!key.startsWith('["fed",')) return undefined;
  try {
    const parsed: unknown = JSON.parse(key);
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed[1] === structureId &&
      Number.isInteger(parsed[2]) &&
      fedSeatReceiptKey(structureId, parsed[2]) === key
    )
      return parsed[2];
  } catch {
    // An unrecognised stored key has no verified side.
  }
  return undefined;
}

type WinnerReceiptArgs = {
  provenance: SideExitProvenance;
  feeder?: HydratedMatchUp;
  structure?: Structure;
  drawDefinition?: DrawDefinition;
  inContextMatchUps?: HydratedMatchUp[];
  receiver?: HydratedMatchUp;
  sideNumber?: number;
};

/** Keep the historical origin inside the receipt; the matchUp that actually delivered it supplies the key. */
export function keyWinnerFeederReceipt({
  provenance,
  feeder,
  structure,
  drawDefinition,
  inContextMatchUps,
  receiver,
  sideNumber,
}: WinnerReceiptArgs): SideExitProvenance {
  if (!feeder || !receiver || !sideNumber) return provenance;
  const structureId = feeder.structureId;
  if (feeder.winnerMatchUpId !== receiver.matchUpId) return provenance;
  const entry = provenance[sideNumber];
  if (!entry || (structure && structure.structureId !== receiver.structureId)) return provenance;
  const key = feederReceiptKey('winner', structureId, feeder.matchUpId);
  const members = structure ? matchUpsOf(structure) : inContextMatchUps?.filter((m) => m.structureId === structureId);
  const domesticSide = structureId === receiver.structureId ? sideOfWinnerEdge(key, receiver, members) : undefined;
  const side = domesticSide ?? linkedFinalWinnerSide(key, receiver, drawDefinition);
  if (side !== sideNumber) {
    const other = 3 - sideNumber;
    if (side !== other || provenance[other] || provenance[key] || !entry.sourceMatchUpId) return provenance;
    if (!provenSingleWinnerSeat(key, side, receiver, feeder, members, drawDefinition)) return provenance;
    const history = inContextMatchUps ?? drawDefinition?.structures?.flatMap(structureMatches) ?? members;
    if (!winnerPathReaches(history, entry.sourceMatchUpId, feeder.matchUpId, receiver.matchUpId)) return provenance;
  }
  const current = { ...provenance, [key]: entry };
  delete current[sideNumber];
  return current;
}

/** A single reversed receipt must be witnessed on an occupied seat, with the other seat accounted for. */
function provenSingleWinnerSeat(
  key: string,
  side: number,
  receiver: HydratedMatchUp,
  feeder: HydratedMatchUp,
  members?: MatchUp[],
  draw?: DrawDefinition,
): boolean {
  const seats = receiver.sides?.filter((s) => s.drawPosition);
  if (seats?.length !== 2 || seats[0].drawPosition === seats[1].drawPosition) return false;
  const incoming = members?.filter((m) => m.winnerMatchUpId === receiver.matchUpId);
  if (feeder.structureId !== receiver.structureId || incoming?.length !== 2)
    return linkedFinalWinnerSide(key, receiver, draw) === side;
  if (incoming[0].matchUpId === incoming[1].matchUpId || !incoming.some((m) => m.matchUpId === feeder.matchUpId))
    return false;
  return incoming.every((donor) => {
    const occupied = seats.filter((s) => s.drawPosition && donor.drawPositions?.includes(s.drawPosition));
    return occupied.length === 1 && occupied[0].sideNumber === (donor.matchUpId === feeder.matchUpId ? side : 3 - side);
  });
}

function structureMatches(structure: Structure): MatchUp[] {
  return [...(matchUpsOf(structure) ?? []), ...(structuresOf(structure)?.flatMap(structureMatches) ?? [])];
}

/** A BYE can relay an earlier winner's exit. Every recorded winner edge from that origin must reach
 * this feeder without crossing the receiver, repeating an ID, or matching multiple records. */
function winnerPathReaches(matches: MatchUp[] | undefined, sourceId: string, feederId: string, receiverId: string) {
  if (!matches) return false;
  const visited = new Set<string>();
  let current: string | undefined = sourceId;
  while (current && !visited.has(current) && current !== receiverId) {
    const found = matches.filter((m) => m.matchUpId === current);
    if (found.length !== 1) return false;
    if (current === feederId) return true;
    visited.add(current);
    current = found[0].winnerMatchUpId;
  }
  return false;
}

/** Two occupied seats can reverse while the double exit is settling. The historical origins stay put;
 * each actual winner edge must independently identify the opposite current seat. */
export function keyReversedWinnerPair(
  provenance: SideExitProvenance,
  receiver: HydratedMatchUp,
  structure: Structure,
  feeder: HydratedMatchUp,
  paired: HydratedMatchUp,
  sideNumber: number,
) {
  const otherSide = 3 - sideNumber;
  const entry = provenance[sideNumber];
  const otherEntry = provenance[otherSide];
  if (
    !entry ||
    !otherEntry ||
    receiver.structureId !== structure.structureId ||
    feeder.structureId !== structure.structureId ||
    paired.structureId !== structure.structureId ||
    feeder.matchUpId === paired.matchUpId ||
    entry.sourceMatchUpId !== feeder.matchUpId ||
    otherEntry.sourceMatchUpId !== paired.matchUpId
  )
    return provenance;
  const donors = matchUpsOf(structure)?.filter((m) => m.winnerMatchUpId === receiver.matchUpId);
  if (donors?.length !== 2) return provenance;
  const onSide = (id: string, side: number) => {
    const donor = donors.find((m) => m.matchUpId === id);
    const occupied = receiver.sides?.filter((s) => s.drawPosition && donor?.drawPositions?.includes(s.drawPosition));
    return occupied?.length === 1 && occupied[0].sideNumber === side;
  };
  if (!onSide(feeder.matchUpId, otherSide) || !onSide(paired.matchUpId, sideNumber)) return provenance;
  const current = {
    ...provenance,
    [feederReceiptKey('winner', structure.structureId, feeder.matchUpId)]: entry,
    [feederReceiptKey('winner', structure.structureId, paired.matchUpId)]: otherEntry,
  };
  delete current[sideNumber];
  delete current[otherSide];
  return current;
}

/** With two winner feeders, the current occupied position fixes the side. With neither seat occupied,
 * the draw's feeder order fixes it. The stored receipt does not change when that side changes. */
export function winnerFeederSide(target: HydratedMatchUp, feeder: MatchUp, other: MatchUp, index: number) {
  const occupied = target.sides?.filter((side) => side.drawPosition) ?? [];
  if (!occupied.length) return target.drawPositions?.some(Boolean) ? undefined : index + 1;
  const seatedFrom = (source: MatchUp) =>
    occupied.filter((side) => side.drawPosition && source.drawPositions?.includes(side.drawPosition));
  const own = seatedFrom(feeder);
  const opposite = seatedFrom(other);
  if (own.length > 1 || opposite.length > 1) return undefined;
  const side = own[0]?.sideNumber;
  const paired = opposite[0]?.sideNumber;
  if (side === paired) return undefined;
  if (side === 1 || side === 2) return side;
  if (paired === 1 || paired === 2) return 3 - paired;
  return undefined;
}

/** In a rematch the domestic feeder and final share both positions. Their ordered positions
 * bind the same side in both matches; the backdraw's positions belong to a different structure. */
function rematchWinnerSide(feeder: MatchUp, target: HydratedMatchUp) {
  if (feeder.winningSide !== 1 && feeder.winningSide !== 2) return undefined;
  const status = feeder.matchUpStatus;
  if (status !== COMPLETED && status !== WALKOVER && status !== RETIRED && status !== DEFAULTED) return undefined;
  const [lower, upper] = feeder.drawPositions ?? [];
  if (feeder.drawPositions?.length !== 2 || !(lower < upper) || target.sides?.length !== 2) return undefined;
  if (
    target.sides.some((side) => side.sideNumber === 1 && side.drawPosition === lower) &&
    target.sides.some((side) => side.sideNumber === 2 && side.drawPosition === upper)
  )
    return feeder.winningSide;
  return undefined;
}

/** Read a winner receipt even when the optional feeder IDs were never stored.
 * Equal-sized rounds feed straight on. A halved round pairs adjacent winners.
 * A missing, repeated or conflicting position cannot certify a side. */
function winnerFeeders(target: HydratedMatchUp, members?: MatchUp[]) {
  const stored = members?.filter((m) => m.winnerMatchUpId === target.matchUpId);
  const { roundNumber, roundPosition, feedRound } = target;
  if (!members || stored?.length || !roundNumber || !roundPosition || roundNumber < 2) return stored;
  const receiving = members.filter((m) => m.roundNumber === roundNumber);
  const previous = members.filter((m) => m.roundNumber === roundNumber - 1);
  if (receiving.filter((m) => m.roundPosition === roundPosition).length !== 1) return;
  const width = winnerFeedWidth(previous.length, receiving.length);
  if (width !== (feedRound ? 1 : 2)) return;
  const feeders = previous.filter((m) => m.roundPosition && Math.ceil(m.roundPosition / width) === roundPosition);
  if (feeders.length !== width || feeders.some((m) => m.winnerMatchUpId)) return;
  return feeders;
}

/** Resolve the certified winner of the previous round, or one of the two winners a normal bracket pairs. */
function sideOfWinnerEdge(key: string, target: HydratedMatchUp, members?: MatchUp[], linkedFinal = false) {
  if (target.drawPositions?.some(Boolean) && !target.sides?.some((side) => side.drawPosition)) return undefined;
  const feeders = winnerFeeders(target, members)?.sort((a, b) => (a.roundPosition ?? 0) - (b.roundPosition ?? 0));
  const index = feeders?.findIndex((m) => key === feederReceiptKey('winner', target.structureId, m.matchUpId));
  if (!feeders || index === undefined || index < 0) return undefined;
  if (target.feedRound) {
    if (feeders.length !== 1) return undefined;
    const feeder = feeders[0];
    if (
      !feeder.roundNumber ||
      feeder.roundNumber + 1 !== target.roundNumber ||
      !feeder.roundPosition ||
      feeder.roundPosition !== target.roundPosition
    )
      return undefined;
    const occupied = target.sides?.filter((s) => s.drawPosition) ?? [];
    // The advancing seat starts on side two. Once occupied, use the feeder's actual position.
    if (!occupied.length) return 2;
    const joined = occupied.filter((s) => !!s.drawPosition && feeder.drawPositions?.includes(s.drawPosition));
    if (joined.length === 1) return joined[0].sideNumber;
    if (linkedFinal && joined.length === 2) return rematchWinnerSide(feeder, target);
    return occupied.length === 1 && occupied[0].sideNumber === 1 ? 2 : undefined;
  }
  if (
    feeders.length !== 2 ||
    !feeders[0].roundPosition ||
    !feeders[1].roundPosition ||
    feeders[0].roundPosition === feeders[1].roundPosition ||
    feeders[0].matchUpId === feeders[1].matchUpId
  )
    return undefined;
  return winnerFeederSide(target, feeders[index], feeders[1 - index], index);
}

/** A final reached by a winner from another structure pairs that entrant with the one domestic feeder.
 * Both ends of the link must name a unique match. Positions in the two structures cannot be compared. */
function linkedFinalWinnerSide(key: string, target: HydratedMatchUp, draw?: DrawDefinition) {
  if (!draw || !target.feedRound || target.hasFedDrawPosition || !target.roundNumber || target.roundNumber < 2)
    return undefined;
  const links = draw.links?.filter(
    (link) =>
      link.linkType === 'WINNER' &&
      link.target.structureId === target.structureId &&
      link.target.roundNumber === target.roundNumber,
  );
  if (links?.length !== 1) return undefined;
  const [link] = links;
  if (
    link.linkCondition ||
    link.source.structureId === target.structureId ||
    link.target.feedProfile !== 'TOP_DOWN' ||
    link.target.positionInterleave ||
    link.target.groupedOrder?.length
  )
    return undefined;
  const source = draw.structures?.find((s) => s.structureId === link.source.structureId);
  const members = matchUpsOf(draw.structures?.find((s) => s.structureId === target.structureId));
  const donors = matchUpsOf(source)?.filter((m) => m.roundNumber === link.source.roundNumber);
  const receivers = members?.filter((m) => m.roundNumber === target.roundNumber);
  if (!source || donors?.length !== 1 || receivers?.length !== 1 || receivers[0].matchUpId !== target.matchUpId)
    return undefined;
  const [donor] = donors;
  if (donor.winnerMatchUpId && donor.winnerMatchUpId !== target.matchUpId) return undefined;
  const domestic = winnerFeeders(target, members);
  if (domestic?.length !== 1) return undefined;
  const domesticKey = feederReceiptKey('winner', target.structureId, domestic[0].matchUpId);
  const externalKey = feederReceiptKey('winner', source.structureId, donor.matchUpId);
  if (key !== domesticKey && key !== externalKey) return undefined;
  const side = sideOfWinnerEdge(domesticKey, target, members, true);
  if (side !== 1 && side !== 2) return undefined;
  return key === domesticKey ? side : 3 - side;
}

export function sideOfWinnerFeederKey(
  key: string,
  target: HydratedMatchUp,
  structure: Structure,
  drawDefinition?: DrawDefinition,
) {
  if (target.structureId !== structure.structureId) return undefined;
  return sideOfWinnerEdge(key, target, matchUpsOf(structure)) ?? linkedFinalWinnerSide(key, target, drawDefinition);
}
