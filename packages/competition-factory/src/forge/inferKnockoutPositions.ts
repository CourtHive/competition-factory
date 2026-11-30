import { SINGLE_ELIMINATION, MAIN, ROUND_OUTCOME } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, MatchUp, PositionAssignment } from '@Types/tournamentTypes';
import { BYE } from '@Constants/matchUpStatusConstants';

type Refusal = { status: 'unresolved'; reason: string; matchUpId?: string };
const refuse = (reason: string, m?: MatchUp): Refusal => ({ status: 'unresolved', reason, matchUpId: m?.matchUpId });

function sideIds(m: MatchUp) {
  return [1, 2].map((n) => m.sides?.find((s) => s.sideNumber === n)?.participantId);
}

// A pending feeder can carry its position on a stored side before the match has drawPositions.
function recordedRoundSlot(match: MatchUp) {
  const raw = match.drawPositions?.find((n) => n > 0);
  if (raw) return Math.ceil(raw / 2 ** match.roundNumber!);
  for (const side of match.sides ?? []) {
    if ('drawPosition' in side && typeof side.drawPosition === 'number')
      return Math.ceil(side.drawPosition / 2 ** match.roundNumber!);
  }
  return undefined;
}

// In an ordinary knockout, the winner of a match occupies exactly one of its parent's two sides.
// A numbered slot can also identify the feeder before anyone has won it.
function orderRound(round: MatchUp[], parents: MatchUp[]) {
  const slots = new Map<number, MatchUp>();
  const parentSeats = new Map<string, number>();
  for (const [index, parent] of parents.entries()) {
    for (const [side, id] of sideIds(parent).entries()) {
      if (!id) continue;
      if (parentSeats.has(id)) return refuse('duplicate-import-side', parent);
      parentSeats.set(id, 2 * index + side + 1);
    }
  }
  for (const m of round) {
    const ids = sideIds(m);
    const winner =
      m.matchUpStatus === BYE && m.roundNumber === 1 ? ids.find(Boolean) : m.winningSide && ids[m.winningSide - 1];
    const byWinner = winner ? parentSeats.get(winner) : undefined;
    const byPosition = recordedRoundSlot(m);
    const slot = m.roundPosition ?? byWinner ?? byPosition;
    if (!slot || !Number.isInteger(slot) || slot < 1 || slot > round.length || slots.has(slot))
      return refuse('unresolved-feeder-slot', m);
    if ((byWinner && slot !== byWinner) || (byPosition && slot !== byPosition))
      return refuse('conflicting-feeder-slot', m);
    const parent = parents[Math.floor((slot - 1) / 2)];
    const occupant = sideIds(parent)[(slot - 1) % 2];
    if (occupant !== (winner || undefined) || (m.winnerMatchUpId && m.winnerMatchUpId !== parent.matchUpId))
      return refuse('conflicting-feeder-side', m);
    m.roundPosition = slot;
    m.winnerMatchUpId = parent.matchUpId;
    slots.set(slot, m);
  }
  return Array.from({ length: round.length }, (_, i) => slots.get(i + 1)!);
}

function openingOrder(matches: MatchUp[]): MatchUp[] | Refusal {
  const rounds = new Map<number, MatchUp[]>();
  for (const m of matches) {
    if (!m.roundNumber || !Number.isInteger(m.roundNumber) || m.roundNumber < 1 || m.loserMatchUpId)
      return refuse('unresolved-import-round', m);
    // The Factory read model can emit an unnumbered placeholder for a side still waiting for its feeder.
    const sides = (m.sides ?? []).filter(
      (side) => side.sideNumber !== undefined || side.participantId !== undefined || 'drawPosition' in side,
    );
    if (
      sides.some((s) => ![1, 2].includes(s.sideNumber ?? 0)) ||
      new Set(sides.map((s) => s.sideNumber)).size !== sides.length
    )
      return refuse('ambiguous-import-side', m);
    if (m.winningSide !== undefined && (![1, 2].includes(m.winningSide) || !sideIds(m)[m.winningSide - 1]))
      return refuse('invalid-import-winner', m);
    if (m.matchUpStatus === BYE && (m.roundNumber !== 1 || sideIds(m).filter(Boolean).length !== 1))
      return refuse('unresolved-import-bye', m);
    if (!rounds.has(m.roundNumber)) rounds.set(m.roundNumber, []);
    rounds.get(m.roundNumber)!.push(m);
  }
  const first = rounds.get(1) ?? [];
  const depth = Math.log2(first.length) + 1;
  if (!Number.isInteger(depth) || rounds.size !== depth || rounds.get(depth)?.length !== 1)
    return refuse('incomplete-import-bracket');
  let ordered = rounds.get(depth)!;
  const final = ordered[0];
  if ((final.roundPosition !== undefined && final.roundPosition !== 1) || final.winnerMatchUpId)
    return refuse('conflicting-final-slot', final);
  final.roundPosition = 1;
  for (let r = depth - 1; r > 0; r--) {
    const round = rounds.get(r);
    if (!round || round.length !== ordered.length * 2) return refuse('incomplete-import-bracket');
    const result = orderRound(round, ordered);
    if (!Array.isArray(result)) return result;
    ordered = result;
  }
  return ordered;
}

function assignOpeningSeats(ordered: MatchUp[], assignments: PositionAssignment[]): Map<string, number> | Refusal {
  const positions = new Map<string, number>();
  for (const m of ordered) {
    for (const [i, id] of sideIds(m).entries()) {
      const drawPosition = (m.roundPosition! - 1) * 2 + i + 1;
      if (!id && m.matchUpStatus === BYE) {
        assignments.push({ drawPosition, bye: true });
        continue;
      }
      if (!id || positions.has(id)) return refuse('unresolved-opening-side', m);
      positions.set(id, drawPosition);
      assignments.push({ drawPosition, participantId: id });
    }
  }
  return positions;
}

function positionMatch(m: MatchUp, positions: Map<string, number>): Refusal | undefined {
  const seats: number[] = [];
  const ids = sideIds(m);
  for (const [index, id] of ids.entries()) {
    const side = m.sides?.find((s) => s.sideNumber === index + 1);
    let position = id ? positions.get(id) : undefined;
    if (id && !position) return refuse('unknown-import-entrant', m);
    if (!id && m.matchUpStatus === BYE) position = (m.roundPosition! - 1) * 2 + index + 1;
    if (side && 'drawPosition' in side && side.drawPosition !== position)
      return refuse('conflicting-import-positions', m);
    if (position !== undefined) seats.push(position);
  }
  if (
    m.drawPositions !== undefined &&
    (m.drawPositions.length !== seats.length ||
      m.drawPositions.findIndex((position, i) => position !== seats[i]) !== -1)
  )
    return refuse('conflicting-import-positions', m);
  m.drawPositions ??= seats;
  return undefined;
}

/** Add only geometry justified by the stored sides. The caller owns this copy. */
export function inferKnockoutPositions(draw: DrawDefinition): Refusal | undefined {
  const structure = draw.structures?.[0];
  if (
    draw.drawType !== SINGLE_ELIMINATION ||
    draw.structures?.length !== 1 ||
    !structure ||
    draw.links?.length ||
    !('matchUps' in structure) ||
    !structure.matchUps?.length ||
    (structure.finishingPosition && structure.finishingPosition !== ROUND_OUTCOME) ||
    (structure.stage && structure.stage !== MAIN) ||
    (structure.stageSequence !== undefined && structure.stageSequence !== 1)
  )
    return refuse('unsupported-side-only-geometry');
  const ordered = openingOrder(structure.matchUps);
  if (!Array.isArray(ordered)) return ordered;
  const assignments: PositionAssignment[] = [];
  const positions = assignOpeningSeats(ordered, assignments);
  if (!(positions instanceof Map)) return positions;
  for (const match of structure.matchUps) {
    const failure = positionMatch(match, positions);
    if (failure) return failure;
  }
  structure.positionAssignments = assignments;
  structure.finishingPosition ??= ROUND_OUTCOME;
  structure.stage ??= MAIN;
  structure.stageSequence ??= 1;
  return undefined;
}
