import { normalizeDrawPositions } from '@Mutate/matchUps/drawPositions/normalizeDrawPositions';
import { feedInMatchUps } from '@Assemblies/generators/drawDefinitions/feedInMatchUps';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getMalformedRoundLink } from '@Query/drawDefinition/linkGetter';
import { addGoesTo } from '@Query/matchUps/addGoesTo';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_MATCHUP,
  FICQF,
  FICR16,
  FICSF,
  TOP_DOWN,
  BOTTOM_UP,
  LOSER,
  MAIN,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition, MatchUp, PositionAssignment } from '@Types/tournamentTypes';

export const linkedKnockouts = new Set<string>([
  COMPASS,
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP,
  FICQF,
  FICSF,
  FICR16,
]);

const UNRESOLVED_FEEDER_SLOT = 'unresolved-feeder-slot';

const INCOMPLETE_IMPORT_LINKS = 'incomplete-import-links';

type Failure = { status: 'unresolved'; reason: string; matchUpId?: string };
const refuse = (reason: string, m?: MatchUp): Failure => ({ status: 'unresolved', reason, matchUpId: m?.matchUpId });

export function importedParticipants(match: MatchUp) {
  return [1, 2].map((n) => match.sides?.find((s) => s.sideNumber === n)?.participantId);
}

// A receiving round either pairs the previous winners or gives each winner one newly fed opponent.
// Ask the same bracket builder as generation for the reserved seats, including unfilled feed positions.
function baseline(matches: MatchUp[], incoming: number[], main: boolean) {
  const widths = new Map<number, number>();
  const slots = new Set<string>();
  for (const m of matches) {
    const slot = m.roundNumber + '/' + m.roundPosition;
    if (
      !Number.isSafeInteger(m.roundNumber) ||
      !(m.roundNumber! > 0) ||
      !Number.isSafeInteger(m.roundPosition) ||
      !(m.roundPosition! > 0) ||
      slots.has(slot)
    )
      return refuse(UNRESOLVED_FEEDER_SLOT, m);
    widths.set(m.roundNumber!, (widths.get(m.roundNumber!) ?? 0) + 1);
    slots.add(slot);
  }
  const first = widths.get(1);
  if (!first || !Number.isInteger(Math.log2(first)) || widths.get(widths.size) !== 1)
    return refuse('incomplete-import-bracket');
  const feeds: number[] = [];
  const fedRounds = main ? [] : [1];
  for (let r = 2; r <= widths.size; r++) {
    const width = widths.get(r);
    if (width && width === widths.get(r - 1)) {
      feeds.push(width);
      fedRounds.push(r);
    } else if (!width || width * 2 !== widths.get(r - 1)) return refuse('incomplete-import-bracket');
  }
  if (incoming.length !== fedRounds.length || fedRounds.some((r) => !incoming.includes(r)))
    return refuse(INCOMPLETE_IMPORT_LINKS);
  // With no feeds, skip every base round so the generator builds an ordinary knockout.
  const { matchUps } = feedInMatchUps({
    baseDrawSize: first * 2,
    feedRoundsProfile: feeds,
    skipRounds: widths.size,
    idPrefix: 'slot',
  });
  return new Map(matchUps.map((m) => [m.roundNumber + '/' + m.roundPosition, m.drawPositions ?? []]));
}

function linkedStructures(draw: DrawDefinition) {
  const structures = draw.structures ?? [];
  const main = structures.filter((s) => s.stage === MAIN);
  const links = draw.links ?? [];
  if (main.length !== 1 || structures.length < 2 || !links.length || getMalformedRoundLink(draw))
    return refuse(INCOMPLETE_IMPORT_LINKS);
  const sources = new Set<string>();
  const parents = new Map<string, string>();
  for (const link of links) {
    const source = structures.find((s) => s.structureId === link.source.structureId);
    const target = structures.find((s) => s.structureId === link.target.structureId);
    const sourceWidth = matchUpsOf(source)?.filter((m) => m.roundNumber === link.source.roundNumber).length;
    const targetWidth = matchUpsOf(target)?.filter((m) => m.roundNumber === link.target.roundNumber).length;
    const key = JSON.stringify([link.source.structureId, link.source.roundNumber]);
    const condition =
      draw.drawType === FIRST_MATCH_LOSER_CONSOLATION && link.source.roundNumber === 2 ? FIRST_MATCHUP : undefined;
    if (link.linkCondition !== condition) return refuse(INCOMPLETE_IMPORT_LINKS);

    if (
      link.linkType !== LOSER ||
      ![TOP_DOWN, BOTTOM_UP].includes(link.target.feedProfile) ||
      !sourceWidth ||
      !targetWidth ||
      sourceWidth !== targetWidth * (link.target.roundNumber === 1 ? 2 : 1) ||
      sources.has(key)
    )
      return refuse(INCOMPLETE_IMPORT_LINKS);
    if (parents.has(link.target.structureId) && parents.get(link.target.structureId) !== link.source.structureId)
      return refuse(INCOMPLETE_IMPORT_LINKS);
    parents.set(link.target.structureId, link.source.structureId);
    sources.add(key);
  }
  const reachable = new Set([main[0].structureId]);
  for (const id of reachable)
    for (const link of links) if (link.source.structureId === id) reachable.add(link.target.structureId);
  if (reachable.size !== structures.length) return refuse(INCOMPLETE_IMPORT_LINKS);
  return { main: main[0], links, structures };
}

function checkSides(m: MatchUp) {
  if (!Array.isArray(m.sides)) return refuse('missing-import-sides', m);
  const numbered = m.sides.filter(
    (side) => side.sideNumber !== undefined || side.participantId || 'drawPosition' in side,
  );
  if (
    numbered.some((side) => ![1, 2].includes(side.sideNumber ?? 0)) ||
    new Set(numbered.map((side) => side.sideNumber)).size !== numbered.length
  )
    return refuse('ambiguous-import-side', m);
  if (m.winningSide !== undefined && ![1, 2].includes(m.winningSide)) return refuse('invalid-import-winner', m);
  return undefined;
}

function openingAssignments(m: MatchUp, positions: number[], opening: boolean, mainIds: Set<string>, byes: number[]) {
  const participants = importedParticipants(m);
  const assignments: PositionAssignment[] = [];
  for (const [i, drawPosition] of positions.entries()) {
    const assignment: PositionAssignment = { drawPosition };
    if (opening) {
      const id = participants[i];
      if (id && !mainIds.has(id)) {
        assignment.participantId = id;
        mainIds.add(id);
      } else if (!id && m.matchUpStatus === BYE && participants.some(Boolean)) byes.push(drawPosition);
      else return refuse('unresolved-opening-side', m);
    }
    assignments.push(assignment);
  }
  return assignments;
}

// Initialize a scratch bracket from the opening main entrants alone. Later identities are witnesses for
// replay, never assignments. The native writers place all winners, losers and conditional feed BYEs.
export function prepareLinkedReplay(draw: DrawDefinition) {
  const graph = linkedStructures(draw);
  if ('status' in graph) return graph;
  const { main, links, structures } = graph;
  const byes: number[] = [];
  const mainIds = new Set<string>();
  const edges = new Map<string, [string | undefined, string | undefined]>();
  for (const s of structures) {
    if (!('matchUps' in s) || !s.matchUps?.length) return refuse('unsupported-side-only-geometry');
    const incoming = links.filter((l) => l.target.structureId === s.structureId).map((l) => l.target.roundNumber);
    const seats = baseline(s.matchUps, incoming, s === main);
    if ('status' in seats) return seats;
    const assignments: PositionAssignment[] = [];
    for (const m of s.matchUps) {
      const positions = seats.get(m.roundNumber + '/' + m.roundPosition);
      if (!positions) return refuse(UNRESOLVED_FEEDER_SLOT, m);
      const invalid = checkSides(m);
      if (invalid) return invalid;
      const placed = openingAssignments(m, positions, s === main && m.roundNumber === 1, mainIds, byes);
      if (!Array.isArray(placed)) return placed;
      assignments.push(...placed);
      edges.set(m.matchUpId, [m.winnerMatchUpId, m.loserMatchUpId]);
      delete m.winnerMatchUpId;
      delete m.loserMatchUpId;
      delete m.sides;
      delete m.score;
      delete m.winningSide;
      delete m.sideExitProvenance;
      delete m.sideStatusCodes;
      delete m.matchUpStatusCode;
      m.matchUpStatus = TO_BE_PLAYED;
      m.drawPositions = normalizeDrawPositions(positions);
    }
    s.positionAssignments = assignments.sort((a, b) => a.drawPosition - b.drawPosition);
  }
  const { goesToMap, error } = addGoesTo({ drawDefinition: draw });
  if (error) return refuse(UNRESOLVED_FEEDER_SLOT);
  for (const [id, [winner, loser]] of edges) {
    if ((winner && winner !== goesToMap.winnerMatchUpIds[id]) || (loser && loser !== goesToMap.loserMatchUpIds[id]))
      return { status: 'unresolved' as const, reason: 'conflicting-feeder-slot', matchUpId: id };
  }
  return { byes, structureId: main.structureId };
}

export function restoreMatchGeometry(original: MatchUp, replayed: MatchUp, sidePositions?: (number | undefined)[]) {
  original.drawPositions ??= structuredClone(replayed.drawPositions ?? []);
  if (replayed.winnerMatchUpId) original.winnerMatchUpId ??= replayed.winnerMatchUpId;
  if (replayed.loserMatchUpId) original.loserMatchUpId ??= replayed.loserMatchUpId;
  for (const side of original.sides ?? []) {
    if (!('drawPosition' in side) || side.drawPosition === undefined) continue;
    if (sidePositions?.[(side.sideNumber ?? 0) - 1] !== side.drawPosition)
      return refuse('conflicting-import-positions', original);
  }
  return undefined;
}
