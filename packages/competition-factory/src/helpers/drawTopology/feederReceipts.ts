import { matchUpsOf } from './structureMembers';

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
  const side =
    structureId === receiver.structureId
      ? sideOfWinnerEdge(key, receiver, members)
      : linkedFinalWinnerSide(key, receiver, drawDefinition);
  if (side !== sideNumber) return provenance;
  const current = { ...provenance, [key]: entry };
  delete current[sideNumber];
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

/** Resolve the certified winner of the previous round, or one of the two winners a normal bracket pairs. */
function sideOfWinnerEdge(key: string, target: HydratedMatchUp, members?: MatchUp[]) {
  if (target.drawPositions?.some(Boolean) && !target.sides?.some((side) => side.drawPosition)) return undefined;
  const feeders = members
    ?.filter((m) => m.winnerMatchUpId === target.matchUpId)
    .sort((a, b) => (a.roundPosition ?? 0) - (b.roundPosition ?? 0));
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
  if (
    key !== feederReceiptKey('winner', source.structureId, donor.matchUpId) ||
    (donor.winnerMatchUpId && donor.winnerMatchUpId !== target.matchUpId)
  )
    return undefined;
  const domestic = members?.filter((m) => m.winnerMatchUpId === target.matchUpId);
  if (domestic?.length !== 1) return undefined;
  const side = sideOfWinnerEdge(feederReceiptKey('winner', target.structureId, domestic[0].matchUpId), target, members);
  return side === 1 || side === 2 ? 3 - side : undefined;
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
