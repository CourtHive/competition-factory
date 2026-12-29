import { exitScoreLines, teamDecisionStands } from '@Query/matchUps/exitScoreLines';
import { linesHoldResult } from '@Query/matchUp/tieMatchUpScore/linesHoldResult';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
import { generateTieMatchUpScore } from '@Query/matchUp/tieMatchUpScore/generateTieMatchUpScore';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { getOrderedDrawPositions } from '@Query/matchUps/getOrderedDrawPositions';
import { isUnscoredOutcome } from '@Query/matchUp/getDrawPositionWinCount';
import { undefinedKeyPaths } from '@Tests/helpers/undefinedKeyPaths';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import { isDeepStrictEqual } from 'node:util';

// constants and types
import { AD_HOC, CONTAINER, FIRST_MATCHUP, LOSER, ROUND_OUTCOME, WINNER } from '@Constants/drawDefinitionConstants';
import { BYE, DEAD_RUBBER, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/participantConstants';
import type {
  DrawDefinition,
  Event,
  ItemStructure,
  MatchUp,
  Side,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

export type DrawViolation = {
  drawId: string;
  structureId: string;
  matchUpId: string;
  roundNumber?: number;
  roundPosition?: number;
  sideNumber?: number;
  rule: string;
  detail: string;
};

type Item = {
  structure: ItemStructure;
  match: MatchUp;
  positions: (number | undefined)[];
  occupants: (string | undefined)[];
  fed: boolean;
  advanced: Set<number | undefined>;
  nextRoundId?: string;
};

type Report = (item: Item, rule: string, detail: string, sideNumber?: number, match?: MatchUp) => void;

function leaves(structures: Structure[] = []): ItemStructure[] {
  return structures.flatMap((s) => (s.structureType === CONTAINER ? leaves(s.structures) : [s]));
}

function real(m: MatchUp) {
  return (m.drawPositions ?? []).filter((n) => Number.isInteger(n) && n > 0);
}

/** Bind raw seats within a structure. Two positions sort numerically. For a lone position the
 * enclosing round distinguishes a fed seat from an advance. AD_HOC stores IDs on the sides. */
function read(draw: DrawDefinition): Item[] {
  return leaves(draw.structures).flatMap((structure) => {
    const seats = new Map(
      structure.positionAssignments?.map((a) => [a.drawPosition, a.bye ? undefined : a.participantId]),
    );
    const matchUps = structure.matchUps ?? [];
    const winnerLinkRoundNumbers = (draw.links ?? [])
      .filter((l) => l.target.structureId === structure.structureId && l.linkType === WINNER)
      .map((l) => l.target.roundNumber);
    const { roundProfile, roundMatchUps } = getRoundMatchUps({ matchUps, winnerLinkRoundNumbers });
    return matchUps.map((match) => {
      const { roundNumber } = match;
      const raw = real(match);
      const ordered =
        raw.length === 1
          ? getOrderedDrawPositions({ drawPositions: raw, roundNumber, roundProfile }).orderedDrawPositions
          : raw.toSorted((a, b) => a - b);
      const positions = [0, 1].map((i) => (raw.includes(ordered[i] as number) ? ordered[i] : undefined));
      const occupants = positions.map((p, i) => {
        if (p) return seats.get(p);
        if (draw.drawType === AD_HOC) return match.sides?.find((s) => s.sideNumber === i + 1)?.participantId;
        return undefined;
      });
      // Equal-size round-robin rounds pair the same group again. No seat is being fed.
      const group = draw.structures?.some(
        (parent) => parent.structureType === CONTAINER && parent.structures.includes(structure),
      );
      const fed = !group && !!roundNumber && !!roundProfile?.[roundNumber]?.hasFedDrawPosition;
      const advanced = new Set<number | undefined>(roundProfile?.[(roundNumber ?? 0) - 1]?.drawPositions);
      // A saved draw can omit a winner ID. Check the actual bracket even if another ID is present.
      const current = roundNumber && roundMatchUps?.[roundNumber];
      const next = roundNumber && roundMatchUps?.[roundNumber + 1];
      let nextRoundId: string | undefined;
      if (!group && structure.finishingPosition === ROUND_OUTCOME && current && next && match.roundPosition) {
        let position: number | undefined;
        if (next.length === current.length) position = match.roundPosition;
        if (next.length * 2 === current.length) position = Math.ceil(match.roundPosition / 2);
        if (position) nextRoundId = next.find((m) => m.roundPosition === position)?.matchUpId;
      }
      return { structure, match, positions, occupants, fed, advanced, nextRoundId };
    });
  });
}

function checkSides(item: Item, teams: Map<string, Set<string>>, seen: Set<string>, report: Report) {
  const { match } = item;
  const raw = real(match);
  if (raw.length > 2 || new Set(raw).size !== raw.length) report(item, 'capacity', String(raw));
  if (raw.length === 2 && raw[0] > raw[1]) report(item, 'position-order', String(raw));
  checkStoredSides(item, teams, report);
  checkSeats(item, seen, report);
}
function checkStoredSides(item: Item, teams: Map<string, Set<string>>, report: Report) {
  const { match, positions, occupants } = item;
  const sides = new Set<number>();
  for (const side of match.sides ?? []) {
    const { sideNumber, participantId, lineUp } = side;
    if (!sideNumber || ![1, 2].includes(sideNumber) || sides.has(sideNumber)) {
      report(item, 'side-number', String(sideNumber), sideNumber);
      continue;
    }
    sides.add(sideNumber);
    const p = positions[sideNumber - 1];
    const stored = (side as Side & { drawPosition?: number }).drawPosition;
    if (stored !== undefined && p !== stored) report(item, 'side-position', `${stored} vs ${p}`, sideNumber);
    const owner = occupants[sideNumber - 1];
    if (participantId && owner !== participantId)
      report(item, 'side-assignment', `${participantId} vs ${owner}`, sideNumber);
    if (!lineUp?.length) continue;
    const members = owner && teams.get(owner);
    if (!members) report(item, 'orphan-lineup', `position ${p}`, sideNumber);
    else
      for (const entry of lineUp)
        if (!members.has(entry.participantId))
          report(item, 'lineup-owner', `${entry.participantId} outside ${owner}`, sideNumber);
  }
}
function checkSeats(item: Item, seen: Set<string>, report: Report) {
  const { match, structure, positions, occupants, advanced, fed } = item;
  for (const [i, p] of positions.entries()) {
    if (p && !structure.positionAssignments?.some((a) => a.drawPosition === p))
      report(item, 'missing-assignment', String(p), i + 1);
    if (p && fed && advanced.has(p) !== (i === 1)) report(item, 'feed-side', String(p), i + 1);
    const id = occupants[i];
    if (!id || !match.roundNumber) continue;
    const key = JSON.stringify([structure.structureId, match.roundNumber, id]);
    if (seen.has(key)) report(item, 'duplicate-seat', key, i + 1);
    seen.add(key);
  }
}

/** Recount ordinary line and collection points without the dual tally writer. Formats
 * awarding sets, games or groups require their own scoring rules. */
function lineScore(args: Parameters<typeof generateTieMatchUpScore>[0]): ReturnType<typeof generateTieMatchUpScore> {
  const { tieFormat } = resolveTieFormat(args);
  const goal = tieFormat?.winCriteria?.valueGoal;
  if (!tieFormat || !goal || tieFormat.collectionGroups?.length) return generateTieMatchUpScore(args);
  const points = [0, 0];
  for (const collection of tieFormat.collectionDefinitions) {
    const lines = args.matchUp.tieMatchUps?.filter((l) => l.collectionId === collection.collectionId) ?? [];
    const wins = [1, 2].map((n) => lines.filter((l) => l.winningSide === n).length);
    if (collection.matchUpValue !== undefined) {
      for (const i of [0, 1]) points[i] += wins[i] * collection.matchUpValue;
    } else if (collection.collectionValue !== undefined && !collection.winCriteria && collection.matchUpCount) {
      for (const i of [0, 1]) if (wins[i] * 2 > collection.matchUpCount) points[i] += collection.collectionValue;
    } else return generateTieMatchUpScore(args);
  }
  const winner = points.findIndex((n) => n >= goal);
  return {
    winningSide: winner < 0 ? undefined : winner + 1,
    scoreStringSide1: points.join('-'),
    set: { side1Score: points[0], side2Score: points[1] },
  };
}

// An unscored decision can have later results. A counted line can be
// identified by its receipt or by the score it contributed to before the call.
function countedLines(match: MatchUp, previous?: MatchUp) {
  const set = match.score?.sets?.[0];
  let entries = exitScoreLines(match);
  if (!set && !entries && previous?.matchUpStatus === match.matchUpStatus && previous?.score?.sets?.length) {
    entries =
      exitScoreLines(previous) ??
      previous.tieMatchUps?.filter((line) => linesHoldResult([line])).map((line) => line.matchUpId);
  }
  if (!set && !entries?.length) return;
  if (!entries) return match.tieMatchUps;
  // Keep the full collection size when checking an aggregate.
  return match.tieMatchUps?.map((line): MatchUp =>
    entries.includes(line.matchUpId)
      ? line
      : { ...line, matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: undefined },
  );
}

function checkTie(item: Item, drawDefinition: DrawDefinition, event: Event, report: Report, previous?: MatchUp) {
  const { match, occupants, structure } = item;
  if (!match.tieMatchUps?.length) return;
  for (const line of match.tieMatchUps) {
    if (line.winningSide && !occupants[line.winningSide - 1])
      report(item, 'empty-line-winner', line.matchUpId, line.winningSide, line);
    for (const side of line.sides ?? []) {
      if (side.sideNumber !== 1 && side.sideNumber !== 2)
        report(item, 'line-side-number', String(side.sideNumber), side.sideNumber, line);
    }
  }
  const held = teamDecisionStands(match.matchUpStatus);
  const set = match.score?.sets?.[0];
  let matchUp = match;
  if (held) {
    if (firstClassOrExtension({ element: match, attribute: 'disableAutoCalc', name: DISABLE_AUTO_CALC })) return;
    if (resolveTieFormat({ matchUp, drawDefinition, structure, event }).tieFormat?.scoreSource === 'REPORTED') return;
    const lines = countedLines(match, previous);
    if (!lines || !linesHoldResult(lines)) return;
    if (!set) {
      report(item, 'tie-score', 'A counted line still stands but the team score is missing');
      return;
    }
    matchUp = { ...match, tieMatchUps: lines };
  } else if (!match.tieMatchUps.some((line) => line.winningSide)) return;
  const expected = lineScore({ matchUp, drawDefinition, structure, event });
  if (expected.error) report(item, 'tie-format', String(expected.error));
  if (!held && !expected.winningSide) return;
  if (!held && expected.winningSide !== match.winningSide)
    report(item, 'tie-winner', `lines ${expected.winningSide} vs dual ${match.winningSide}`, expected.winningSide);
  if (expected.set && (set?.side1Score !== expected.set.side1Score || set?.side2Score !== expected.set.side2Score))
    report(item, 'tie-score', `lines ${expected.scoreStringSide1} vs dual ${match.score?.scoreStringSide1}`);
}

/** A fed round can reserve a position for a participant who has not yet been determined. */
function awaitingFeed(target: Item) {
  if (!target.fed || target.match.winningSide || target.occupants.some(Boolean)) return false;
  const seat = target.structure.positionAssignments?.find((a) => a.drawPosition === target.positions[0]);
  return !!seat && !seat.participantId && !seat.bye && !seat.disableLinks;
}

function declinedSeat(target: Item, participantId: string, source: string) {
  return target.structure.positionAssignments?.some(
    (seat) =>
      seat.bye &&
      seat.disableLinks &&
      !seat.participantId &&
      seat.declinedParticipantId === participantId &&
      seat.declinedMatchUpId === source &&
      target.positions.includes(seat.drawPosition),
  );
}

/** A seat already occupied in the winner destination witnesses an advance even if the
 * source has lost its winner. A BYE advances without a result, including on a saved draw
 * with the status omitted. Round-robin repetitions are not elimination advances. */
function checkAdvance(item: Item, byId: Map<string, Item>, draw: DrawDefinition, report: Report) {
  const { match, structure, nextRoundId, occupants, positions } = item;
  if (match.matchUpStatus === BYE || match.matchUpStatus === DEAD_RUBBER || !occupants.some(Boolean)) return;
  if (structure.positionAssignments?.some((a) => a.bye && positions.includes(a.drawPosition))) return;
  const id = nextRoundId ?? match.winnerMatchUpId;
  const target = id && byId.get(id);
  if (!target || target.match.matchUpStatus === DEAD_RUBBER) return;
  if (
    !nextRoundId &&
    !draw.links?.some(
      (link) =>
        link.linkType === WINNER &&
        link.source.structureId === structure.structureId &&
        link.source.roundNumber === match.roundNumber &&
        link.target.structureId === target.structure.structureId &&
        link.target.roundNumber === target.match.roundNumber,
    )
  )
    return;
  occupants.forEach((participant, i) => {
    if (participant && target.occupants.includes(participant))
      report(item, 'advanced-without-winner', `${participant} in ${target.match.matchUpId}`, i + 1);
  });
}

function checkResult(item: Item, byId: Map<string, Item>, draw: DrawDefinition, report: Report) {
  const { match, occupants, structure } = item;
  if (!match.winningSide) return checkAdvance(item, byId, draw, report);
  if (!occupants[match.winningSide - 1]) report(item, 'empty-winner', String(match.winningSide), match.winningSide);
  if (match.matchUpStatus === BYE || match.matchUpStatus === DOUBLE_WALKOVER || match.matchUpStatus === DOUBLE_DEFAULT)
    return;
  // A stale pointer is still a claim to check, even if the actual destination is correct.
  const feeds: [typeof WINNER | typeof LOSER, string | undefined][] = [
    [WINNER, match.winnerMatchUpId],
    [LOSER, match.loserMatchUpId],
  ];
  if (item.nextRoundId && item.nextRoundId !== match.winnerMatchUpId) feeds.push([WINNER, item.nextRoundId]);
  for (const [way, next] of feeds) {
    const side = way === WINNER ? match.winningSide : 3 - match.winningSide;
    const id = occupants[side - 1];
    // An award against a produced exit has no departing opponent.
    if (!id || !next) continue;
    const target = byId.get(next);
    if (!target) {
      report(item, 'missing-target', next, side);
      continue;
    }
    if (target.match.matchUpStatus === DEAD_RUBBER) continue;
    if (way === WINNER && next === item.nextRoundId && awaitingFeed(target)) continue;
    const link = draw.links?.find(
      (l) =>
        l.linkType === way &&
        l.source.structureId === structure.structureId &&
        l.source.roundNumber === match.roundNumber &&
        l.target.structureId === target.structure.structureId,
    );
    if (
      link?.linkCondition === FIRST_MATCHUP &&
      [...byId.values()].some((other) => {
        const m = other.match;
        return (
          other.structure === structure &&
          (m.roundNumber ?? 0) < (match.roundNumber ?? 0) &&
          m.winningSide &&
          other.occupants[m.winningSide - 1] === id &&
          !isUnscoredOutcome(m)
        );
      })
    )
      continue;
    const seats = target.occupants.filter((x) => x === id);
    if (!seats.length && way === LOSER && link && declinedSeat(target, id, match.matchUpId)) continue;
    if (seats.length !== 1)
      report(item, way === WINNER ? 'winner-seat' : 'loser-seat', `${id} in ${seats.length} seats of ${next}`, side);
  }
}

/** A DRAW link is positioned in one separate call after the container finishes. A tie on
 * group order can be split by the tournament. Only an unambiguous ranking obliges a seat. */
function checkPlayoffSeats(draw: DrawDefinition, items: Item[], report: Report) {
  for (const link of draw.links ?? []) {
    if (!('finishingPositions' in link.source) || !link.source.finishingPositions?.length) continue;
    const source = draw.structures?.find((s) => s.structureId === link.source.structureId);
    if (source?.structureType !== CONTAINER) continue;
    const target = items.filter(
      (x) => x.structure.structureId === link.target.structureId && x.match.roundNumber === link.target.roundNumber,
    );
    const ids = target.flatMap((t) => t.occupants).filter(Boolean);
    if (!ids.length) continue;
    for (const group of leaves(source.structures)) {
      const ranked = (group.positionAssignments ?? []).filter((a) => a.participantId && a.tally?.groupOrder);
      for (const a of ranked) {
        const place = a.tally?.groupOrder;
        if (
          !place ||
          !link.source.finishingPositions.includes(place) ||
          ranked.some((b) => a !== b && place === b.tally?.groupOrder)
        )
          continue;
        const count = ids.filter((id) => id === a.participantId).length;
        if (count !== 1)
          report(
            target[0],
            'playoff-seat',
            `${a.participantId}, place ${place} in ${group.structureName}, occupies ${count} seats`,
          );
      }
    }
  }
}

/** Check the stored record directly. Supply a snapshot from before the call to restrict the
 * undefined-key check to changed matchUps. Other rules always check the entire current draw. */
export function drawInvariants(record: Tournament, before?: Tournament): DrawViolation[] {
  const violations: DrawViolation[] = [];
  const teams = new Map(
    (record.participants ?? [])
      .filter((p) => p.participantType === TEAM)
      .map((t) => [t.participantId, new Set(t.individualParticipantIds)]),
  );
  const prior = new Map(
    (before?.events ?? [])
      .flatMap((e) => e.drawDefinitions ?? [])
      .flatMap((d) => leaves(d.structures))
      .flatMap((s) => s.matchUps ?? [])
      .map((m) => [m.matchUpId, m]),
  );
  for (const event of record.events ?? [])
    for (const draw of event.drawDefinitions ?? []) {
      const items = read(draw);
      const byId = new Map(items.map((item) => [item.match.matchUpId, item]));
      const report: Report = (item, rule, detail, sideNumber, match = item.match) => {
        const { roundNumber, roundPosition } = item.match;
        violations.push({
          drawId: draw.drawId,
          structureId: item.structure.structureId,
          matchUpId: match.matchUpId,
          roundNumber,
          roundPosition,
          sideNumber,
          rule,
          detail,
        });
      };
      const seen = new Set<string>();
      checkPlayoffSeats(draw, items, report);
      for (const item of items) {
        const { match } = item;
        checkSides(item, teams, seen, report);
        checkTie(item, draw, event, report, prior.get(match.matchUpId));
        checkResult(item, byId, draw, report);
        if (!isDeepStrictEqual(prior.get(match.matchUpId), match)) {
          for (const hit of undefinedKeyPaths(match, 'matchUp', 'matchUp')) {
            const index = hit.path.match(/\.tieMatchUps\[(\d+)\]/);
            const owner = index ? match.tieMatchUps?.[Number(index[1])] : match;
            const side = hit.path.match(/\.sides\[(\d+)\]/);
            const sideNumber = side ? owner?.sides?.[Number(side[1])]?.sideNumber : undefined;
            report(item, 'undefined-key', hit.path, sideNumber, owner);
          }
        }
      }
    }
  return violations;
}
