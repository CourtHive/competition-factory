import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { resetDrawDefinition } from '@Mutate/drawDefinitions/resetDrawDefinition';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getProvider } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { assignDrawPositionBye } from '@Mutate/drawDefinitions/assignDrawPositionBye';
import {
  importedParticipants,
  linkedKnockouts,
  prepareLinkedReplay,
  restoreMatchGeometry,
} from './linkedKnockoutReplay';
import { inferKnockoutPositions } from './inferKnockoutPositions';
import { MISSING_MATCHUP_FORMAT } from '@Constants/errorConditionConstants';
import { isAnyExit } from '@Validators/isExit';

import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import {
  DOUBLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
  VOLUNTARY_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

type OutcomeParams = {
  drawId: string;
  matchUpId: string;
  outcome: MatchUpOutcome;
  matchUpFormat?: string;
  propagateExitStatus: boolean;
  disableScoreValidation?: true;
};

type Directive = {
  method: 'setMatchUpStatus';
  params: OutcomeParams;
};
type Unresolved = { status: 'unresolved'; reason: string; matchUpId?: string; detail?: string };
export type DrawRebuildResult =
  | {
      status: 'candidate';
      drawDefinition: DrawDefinition;
      directives: Directive[];
      normalizedStructureId?: string;
      normalizedStructureIds?: string[];
    }
  | Unresolved;

const unresolved = (reason: string, matchUpId?: string, detail?: string): Unresolved => ({
  status: 'unresolved',
  reason,
  matchUpId,
  detail,
});
const supported = new Set<string>([
  ...linkedKnockouts,
  SINGLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  DOUBLE_ELIMINATION,
  ROUND_ROBIN,
]);

function structures(draw: DrawDefinition): Structure[] {
  return (draw.structures ?? []).flatMap(function visit(s): Structure[] {
    return [s, ...(structuresOf(s) ?? []).flatMap(visit)];
  });
}

function matches(draw: DrawDefinition) {
  return structures(draw).flatMap((s) => matchUpsOf(s) ?? []);
}

function uniqueIds(ids: string[]) {
  return ids.every((id) => typeof id === 'string' && !!id) && new Set(ids).size === ids.length;
}

function inspectAssignments(structure: Structure) {
  const items = matchUpsOf(structure);
  if (!items?.length) return undefined;
  const positions = positionAssignmentsOf(structure);
  if (!positions?.length) return unresolved('missing-position-assignments', items[0].matchUpId);
  const occupied = positions.flatMap((a) => (a.participantId ? [a.participantId] : []));
  const seats = positions.map((a) => a.drawPosition);
  if (!uniqueIds(occupied) || new Set(seats).size !== seats.length || seats.some((n) => !Number.isInteger(n) || n < 1))
    return unresolved('ambiguous-position-assignments', items[0].matchUpId);
  return undefined;
}

function inspect(draw: DrawDefinition) {
  if (!draw?.drawId || !draw.structures?.length) return unresolved('invalid-draw');
  if (!supported.has(draw.drawType ?? '') || draw.matchUps?.length || draw.tieFormat || draw.matchUpType === 'TEAM')
    return unresolved('unsupported-draw');
  const all = structures(draw);
  if (!uniqueIds(all.map((s) => s.structureId))) return unresolved('invalid-structure-ids');
  if (all.some((s) => s.stage === VOLUNTARY_CONSOLATION || s.tieFormat || s.matchUpType === 'TEAM'))
    return unresolved('unsupported-structure');
  const list = matches(draw);
  if (!list.length || !uniqueIds(list.map((m) => m.matchUpId))) return unresolved('invalid-match-ids');
  const ids = new Set(list.map((m) => m.matchUpId));
  for (const m of list) {
    if (m.tieMatchUps?.length || m.matchUpType === 'TEAM') return unresolved('unsupported-team-match', m.matchUpId);
    if ([m.winnerMatchUpId, m.loserMatchUpId].some((id) => id && !ids.has(id)))
      return unresolved('missing-feeder-target', m.matchUpId);
  }
  for (const structure of all) {
    const invalid = inspectAssignments(structure);
    if (invalid) return invalid;
  }
  // An unmarked BYE in a receiving structure can be either a manual placement or an exit
  // consequence. Both reset as an existing BYE, so a matching bracket cannot distinguish them.
  if (list.some((m) => isAnyExit(m.matchUpStatus))) {
    const receivers = new Set(draw.links?.map((link) => link.target?.structureId));
    const ambiguous = all.find(
      (s) =>
        receivers.has(s.structureId) &&
        positionAssignmentsOf(s)?.some((a) => a.bye && !a.byeFromPropagation && !a.declinedMatchUpId),
    );
    if (ambiguous) return unresolved('unattributed-downstream-bye', undefined, ambiguous.structureId);
  }
  return undefined;
}

function outcome(m: MatchUp): MatchUpOutcome {
  const score = m.score;
  const hasScore =
    score &&
    (score.scoreStringSide1 ||
      score.scoreStringSide2 ||
      score.sets?.length ||
      score.side1PointScore !== undefined ||
      score.side2PointScore !== undefined);
  return {
    matchUpStatus: m.matchUpStatus ?? TO_BE_PLAYED,
    winningSide: m.winningSide,
    score: hasScore ? score : undefined,
    matchUpStatusCode: m.matchUpStatusCode,
    sideStatusCodes: m.sideStatusCodes,
  };
}

// Plain JSON is the ingest boundary. A missing optional member and an explicit undefined serialize identically.
function same(a: unknown, b: unknown) {
  return a === b || canonicalJson(a ?? null) === canonicalJson(b ?? null);
}

// Some providers display one column of game totals per side ("6 6" / "2 4"). Factory renders
// those very same sets as "6-2 6-4". Accept the column spelling only when both columns reproduce
// the stored sets, and still compare every structured score field.
function sameOutcome(source: MatchUp, played: MatchUp) {
  const a = outcome(source);
  const b = outcome(played);
  if (same(a, b)) return true;
  const sets = a.score?.sets;
  if (
    !sets?.length ||
    !b.score ||
    !a.score ||
    sets.some((set) => set.side1Score === undefined || set.side2Score === undefined) ||
    a.score.scoreStringSide1 !== sets.map((set) => set.side1Score).join(' ') ||
    a.score.scoreStringSide2 !== sets.map((set) => set.side2Score).join(' ')
  )
    return false;
  return same(a, {
    ...b,
    score: { ...b.score, scoreStringSide1: a.score.scoreStringSide1, scoreStringSide2: a.score.scoreStringSide2 },
  });
}

function viewOf(
  drawDefinition: DrawDefinition,
  event: Event,
  tournamentRecord: Tournament,
  sidePositions?: Map<string, (number | undefined)[]>,
) {
  const { matchUps } = getAllDrawMatchUps({
    drawDefinition,
    event,
    tournamentRecord,
    inContext: true,
    afterRecoveryTimes: false,
  });
  const bindings = new Map(
    structures(drawDefinition).map((s) => [
      s.structureId,
      new Map((positionAssignmentsOf(s) ?? []).map((a) => [a.drawPosition, a.participantId])),
    ]),
  );
  const result = new Map<string, (string | undefined)[]>();
  for (const m of matchUps ?? []) {
    const byPosition = bindings.get(m.structureId ?? '');
    const sides = [1, 2].map((n) => m.sides?.find((side) => side.sideNumber === n));
    // Imported records may already name a participant on a stored side. That name alone cannot establish
    // that replay delivered the participant to this seat.
    if (
      sides.some(
        (s) =>
          s?.participantId &&
          (!s.drawPosition ||
            !m.drawPositions?.includes(s.drawPosition) ||
            byPosition?.get(s.drawPosition) !== s.participantId),
      )
    )
      continue;
    sidePositions?.set(
      m.matchUpId,
      sides.map((s) => s?.drawPosition),
    );
    result.set(
      m.matchUpId,
      sides.map((s) => s?.participantId),
    );
  }
  return result;
}

function assignmentFacts(s: Structure) {
  return (positionAssignmentsOf(s) ?? []).map((a) => [
    a.drawPosition,
    a.participantId,
    a.bye,
    a.byeFromPropagation,
    a.qualifier,
    a.disableLinks,
    a.declinedParticipantId,
    a.declinedMatchUpId,
  ]);
}

function scoredAt(m: MatchUp) {
  const value = Date.parse(m.schedule?.scoredTime ?? '');
  return Number.isFinite(value) ? value : Infinity;
}

function replayContext(draw: DrawDefinition) {
  const event: Event = { eventId: 'rebuild-event', eventType: draw.matchUpType, drawDefinitions: [draw] };
  const participants = new Set(
    structures(draw).flatMap((s) => (positionAssignmentsOf(s) ?? []).flatMap((a) => a.participantId ?? [])),
  );
  const tournamentRecord: Tournament = {
    tournamentId: 'rebuild-tournament',
    events: [event],
    participants: [...participants].map((participantId) => ({
      participantId,
      participantType: draw.matchUpType === 'DOUBLES' ? 'PAIR' : 'INDIVIDUAL',
    })),
  };
  return { drawDefinition: draw, event, tournamentRecord };
}

// A positioned BYE survives resetDrawDefinition. A BYE stamped as the consequence of a result must
// instead be earned by replay. Remove only seats that carry the Factory's explicit marker.
function removeProducedByes(draw: DrawDefinition) {
  for (const structure of structures(draw)) {
    const positions = positionAssignmentsOf(structure) ?? [];
    const produced = new Set(positions.filter((a) => a.bye && a.byeFromPropagation).map((a) => a.drawPosition));
    if (!produced.size) continue;
    const structural = new Set(positions.filter((a) => a.bye && !a.byeFromPropagation).map((a) => a.drawPosition));
    for (const m of matchUpsOf(structure) ?? []) {
      const seats = m.drawPositions ?? [];
      if (m.matchUpStatus === BYE && seats.some((p) => produced.has(p)) && !seats.some((p) => structural.has(p)))
        m.matchUpStatus = TO_BE_PLAYED;
    }
    for (const a of positions) {
      if (!produced.has(a.drawPosition)) continue;
      delete a.bye;
      delete a.byeFromPropagation;
    }
  }
}

function enterOutcome(
  context: ReturnType<typeof replayContext>,
  params: OutcomeParams,
  allowUnverifiedScoreFormat: boolean,
) {
  let result = setMatchUpStatus({ ...context, ...params });
  if (allowUnverifiedScoreFormat && result.error?.code === MISSING_MATCHUP_FORMAT.code) {
    params.disableScoreValidation = true;
    result = setMatchUpStatus({ ...context, ...params });
  }
  return result;
}

function resetForReplay(
  draw: DrawDefinition,
  context: ReturnType<typeof replayContext>,
  originals: MatchUp[],
  inferred: boolean,
) {
  const { event, tournamentRecord } = context;
  if (inferred) for (const match of matches(draw)) delete match.sides;
  const expectedSides = viewOf(draw, event, tournamentRecord);
  if (inferred) {
    const mismatch = originals.find((match) => !same(importedParticipants(match), expectedSides.get(match.matchUpId)));
    if (mismatch) return unresolved('conflicting-import-side', mismatch.matchUpId);
  }
  if (expectedSides.size !== originals.length) return unresolved('incomplete-match-view');
  for (const match of matches(draw)) delete match.sideExitProvenance;
  removeProducedByes(draw);
  const reset = resetDrawDefinition({ ...context, removeAssignments: false, removeScheduling: false });
  if (reset.error) return unresolved('reset-refused');
  if (structures(draw).some((s) => positionAssignmentsOf(s)?.some((a) => a.bye && a.byeFromPropagation)))
    return unresolved('reset-retained-propagated-bye');
  return expectedSides;
}

function captureLinkedSides(draw: DrawDefinition) {
  const positioned = structures(draw).filter((s) => positionAssignmentsOf(s)?.length);
  if (positioned.length) {
    const originalContext = replayContext(draw);
    const observed = viewOf(draw, originalContext.event, originalContext.tournamentRecord);
    for (const s of positioned)
      for (const m of matchUpsOf(s) ?? []) {
        const ids = observed.get(m.matchUpId);
        if (!ids || (m.sides && !same(importedParticipants(m), ids)))
          return unresolved('conflicting-import-side', m.matchUpId);
        m.sides ??= ids.map((participantId, index) => ({ participantId, sideNumber: index + 1 }));
      }
  }
  return new Map(matches(draw).map((m) => [m.matchUpId, importedParticipants(m)]));
}

function restoreLinkedAssignments(output: DrawDefinition, draw: DrawDefinition) {
  for (const s of output.structures!) {
    const replayed = draw.structures!.find((item) => item.structureId === s.structureId)!;
    if (!('matchUps' in s)) return unresolved('unsupported-side-only-geometry');
    const positions = positionAssignmentsOf(replayed)!;
    if (s.positionAssignments?.length) {
      const bySeat = new Map(positions.map((a) => [a.drawPosition, a]));
      for (const a of s.positionAssignments) {
        if (a.bye && a.byeFromPropagation === undefined && bySeat.get(a.drawPosition)?.byeFromPropagation)
          a.byeFromPropagation = true;
      }
      if (!same(assignmentFacts(s), assignmentFacts(replayed))) return unresolved('assignment-mismatch');
    } else s.positionAssignments = structuredClone(positions);
  }
  return undefined;
}

function prepareReplay(draw: DrawDefinition, originals: MatchUp[], inferred: boolean) {
  // FMLC can reserve a consolation seat after two ordinary wins. A positioned, blinded BYE
  // would survive reset and mask that write. Start with the opening entrants to re-earn it.
  const conditionalByes =
    draw.drawType === FIRST_MATCH_LOSER_CONSOLATION &&
    draw.structures?.some(
      (s) =>
        s.stage !== MAIN && positionAssignmentsOf(s)?.some((a) => a.bye && !a.byeFromPropagation && !a.disableLinks),
    );
  const linked = linkedKnockouts.has(draw.drawType ?? '') && (inferred || !!conditionalByes);
  const witnesses = linked ? captureLinkedSides(draw) : undefined;
  if (witnesses && !(witnesses instanceof Map)) return witnesses;
  const baseline = linked ? prepareLinkedReplay(draw) : undefined;
  if (baseline && 'status' in baseline) return baseline;
  const context = replayContext(draw);
  const expectedSides = witnesses ?? resetForReplay(draw, context, originals, inferred);
  if (!(expectedSides instanceof Map)) return expectedSides;
  if (baseline) {
    for (const drawPosition of baseline.byes) {
      const result = assignDrawPositionBye({ ...context, drawPosition, structureId: baseline.structureId });
      if (result.error) return unresolved('opening-bye-refused', undefined, result.error.code);
    }
  }
  return { context, expectedSides, linked };
}

function replayOutcomes(
  context: ReturnType<typeof replayContext>,
  originals: MatchUp[],
  working: Map<string, MatchUp>,
  expectedSides: Map<string, (string | undefined)[]>,
  propagateExitStatus: boolean,
  allowUnverifiedScoreFormat: boolean,
) {
  const { drawDefinition: draw, event, tournamentRecord } = context;
  for (const m of originals) {
    const current = working.get(m.matchUpId);
    if (!current) return unresolved('reset-removed-match', m.matchUpId);
    // A per-match scoring format can differ from its draw, including on an unplayed match.
    current.matchUpFormat = m.matchUpFormat;
    delete current.sideStatusCodes;
    delete current.matchUpStatusCode;
  }
  const ordered = originals.toSorted((a, b) => scoredAt(a) - scoredAt(b) || a.matchUpId.localeCompare(b.matchUpId));
  const pending = new Set(
    ordered.filter((m) => m.matchUpStatus !== BYE && !same(outcome(m), { matchUpStatus: TO_BE_PLAYED })),
  );
  const directives: Directive[] = [];
  while (pending.size) {
    const sides = viewOf(draw, event, tournamentRecord);
    const waitingForFeeder = new Set(
      [...pending].flatMap((m) => {
        const source = working.get(m.matchUpId)!;
        return [source.winnerMatchUpId, source.loserMatchUpId];
      }),
    );
    const next = [...pending].find((m) => {
      if (waitingForFeeder.has(m.matchUpId)) return false;
      if (sameOutcome(m, working.get(m.matchUpId)!)) return true;
      const expected = expectedSides.get(m.matchUpId)!;
      return expected.every(Boolean) && same(expected, sides.get(m.matchUpId));
    });
    if (!next) return unresolved('no-ready-result', [...pending][0].matchUpId);
    pending.delete(next);
    if (sameOutcome(next, working.get(next.matchUpId)!)) continue; // already produced by a feeder
    const params: OutcomeParams = {
      drawId: draw.drawId,
      matchUpId: next.matchUpId,
      outcome: structuredClone(outcome(next)),
      matchUpFormat: next.matchUpFormat,
      propagateExitStatus,
    };
    const result = enterOutcome(context, params, allowUnverifiedScoreFormat);
    if (result.error) return unresolved('outcome-refused', next.matchUpId, result.error.code);
    directives.push({ method: 'setMatchUpStatus', params });
  }

  return directives;
}

function replay(
  snapshot: DrawDefinition,
  propagateExitStatus: boolean,
  allowUnverifiedScoreFormat: boolean,
  inferred: boolean,
): DrawRebuildResult {
  const draw = structuredClone(snapshot);
  draw.extensions ??= [];
  const originals = matches(snapshot);
  const prepared = prepareReplay(draw, originals, inferred);
  if ('status' in prepared) return prepared;
  const { context, expectedSides, linked } = prepared;
  const working = new Map(matches(draw).map((m) => [m.matchUpId, m]));
  const directives = replayOutcomes(
    context,
    originals,
    working,
    expectedSides,
    propagateExitStatus,
    allowUnverifiedScoreFormat,
  );
  if (!Array.isArray(directives)) return directives;
  if (!linked && !same(structures(snapshot).map(assignmentFacts), structures(draw).map(assignmentFacts)))
    return unresolved('assignment-mismatch');
  const sidePositions = linked ? new Map<string, (number | undefined)[]>() : undefined;
  const sides = viewOf(draw, context.event, context.tournamentRecord, sidePositions);
  const output = structuredClone(snapshot);
  if (linked) {
    const mismatch = restoreLinkedAssignments(output, draw);
    if (mismatch) return mismatch;
    // Missing downstream BYE evidence admits the same manual-placement alternative as a positioned import.
    if (
      inferred &&
      originals.some((m) => isAnyExit(m.matchUpStatus)) &&
      draw.structures!.some((s) => s.stage !== MAIN && positionAssignmentsOf(s)?.some((a) => a.bye))
    )
      return unresolved('unattributed-downstream-bye');
  }
  for (const original of matches(output)) {
    const id = original.matchUpId;
    const replayed = working.get(id)!;
    if (linked && inferred) {
      const invalid = restoreMatchGeometry(original, replayed, sidePositions?.get(id));
      if (invalid) return invalid;
    }
    if (
      !sameOutcome(original, replayed) ||
      !same(original.drawPositions ?? [], replayed.drawPositions ?? []) ||
      !same(expectedSides.get(id), sides.get(id))
    )
      return unresolved('result-mismatch', id);
    const receipts = new Map(Object.entries(replayed.sideExitProvenance ?? {}));
    if (Object.entries(original.sideExitProvenance ?? {}).some(([key, value]) => !same(value, receipts.get(key))))
      return unresolved('existing-provenance-conflict', id);
    if (replayed.sideExitProvenance) original.sideExitProvenance = structuredClone(replayed.sideExitProvenance);
  }
  return { status: 'candidate', drawDefinition: output, directives };
}

/**
 * Reconstruct a possible progression from a single stored draw. A candidate reproduces the observed sporting
 * state under the given draw's policies and Factory defaults. Its commands describe one reconstruction.
 * A detached copy of the snapshot owns every annotation, including attributes unknown to this Factory version.
 */
export function rebuildDrawDefinition(
  snapshot: DrawDefinition,
  { allowUnverifiedScoreFormat = false } = {},
): DrawRebuildResult {
  try {
    let drawDefinition = snapshot;
    const invalid = inspect(snapshot);
    if (invalid && invalid.reason !== 'missing-position-assignments') return invalid;
    if (invalid && !linkedKnockouts.has(snapshot.drawType ?? '')) {
      drawDefinition = structuredClone(snapshot);
      const failure = inferKnockoutPositions(drawDefinition) ?? inspect(drawDefinition);
      if (failure) return failure;
    }
    const provider = getProvider();
    if (!provider.runWithInstanceState) return unresolved('isolated-state-unavailable');
    const parent = provider.getTournamentRecords();
    const attempt = (propagate: boolean): DrawRebuildResult =>
      provider.runWithInstanceState!(() => {
        if (provider.getTournamentRecords() === parent) return unresolved('isolated-state-unavailable');
        provider.disableNotifications();
        const result = replay(drawDefinition, propagate, allowUnverifiedScoreFormat, !!invalid);
        if (invalid && result.status === 'candidate') {
          const ids = snapshot.structures!.filter((s) => !positionAssignmentsOf(s)?.length).map((s) => s.structureId);
          result.normalizedStructureIds = ids;
          if (ids.length === 1) result.normalizedStructureId = ids[0];
        }
        return result;
      });
    const normal = attempt(false);
    if (!matches(drawDefinition).some((m) => isAnyExit(m.matchUpStatus))) return normal;
    const propagated = attempt(true);
    if (normal.status === 'unresolved') return propagated.status === 'candidate' ? propagated : normal;
    if (propagated.status === 'candidate' && !same(normal.drawDefinition, propagated.drawDefinition))
      return unresolved('ambiguous-exit-origin');
    return normal;
  } catch (error) {
    return unresolved('rebuild-error', undefined, error instanceof Error ? error.message : String(error));
  }
}
