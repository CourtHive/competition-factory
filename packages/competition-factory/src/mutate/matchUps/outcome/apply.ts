import { announceChangedAssignments, announcesAssignments, plannedAssignmentSnapshot } from './assignmentNotices';
import { deleteScheduleAttributes } from '@Mutate/matchUps/schedule/deleteScheduleAttributes';
import { scoredTimeAction } from '@Mutate/matchUps/matchUpStatus/reconcileScoredTimes';
import { UNANNOUNCED_WRITE, UNNAMED_TOURNAMENT } from '@Global/state/noticeIdentity';
import { applyOutcomeOps, RECORDED_ENTITY, splitScoredTimeCleanup } from './ops';
import { addNotice, getTopics, markModified } from '@Global/state/globalState';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { deferResult, noticeEvent, resultValue } from './resultNotices';
import { heldNoticeKey } from '@Mutate/notifications/noticeOwner';
import { unmigratedProvenanceRefusal } from './provenanceWrite';
import { findStructure } from '@Acquire/findStructure';
import {
  liveNoticeEffects,
  type NoticeEffects,
  resolveStructureId,
  modifyMatchUpNotice,
  modifyDrawNotice,
  modifyPositionAssignmentsNotice,
  modifySeedAssignmentsNotice,
  recordAssignmentNotice,
} from '@Mutate/notifications/drawNotifications';

// constants and types
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { INVALID_VALUES, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import type { BuildViewArgs, OutcomeView, PlanShape, Route } from './types';
import { COMPLETED, NOT_PLAYED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { OutcomeOp } from './ops';

type ResultOp = Extract<OutcomeOp, { op: 'setMatchUpResult' }>;
type ArrivalOp = Extract<OutcomeOp, { op: 'setMatchUpDrawPositions' }>;
export type TemporalPhases = {
  result: ResultOp;
  arrival?: ArrivalOp;
  sourceStructureId: string;
  /** Every input op is consumed, including the batch stamp obligations replaced by actual notices. */
  consumed: number;
};

/** Certify ordinary result/arrival occurrences before any live write; unsupported programs remain owed. */
export function compileTemporalPhases({
  args,
  view,
  route,
  ops,
}: {
  args: BuildViewArgs;
  view: OutcomeView;
  route?: Route;
  ops: OutcomeOp[];
}): TemporalPhases | undefined {
  const sourceStructureId = view.targets.source.structureId;
  if (route !== 'winner' || !sourceStructureId || !args.drawDefinition || !args.request.matchUpId) return undefined;
  if (view.isTeam || view.line || view.group || view.existing.winningSide || view.existing.hasSideExitProvenance)
    return undefined;
  if (view.existing.matchUpStatus !== TO_BE_PLAYED || args.request.carries?.schedule) return undefined;
  const result = ops[0];
  if (result?.op !== 'setMatchUpResult' || result.matchUpId !== args.request.matchUpId) return undefined;
  if (result.matchUpStatus !== COMPLETED || result.score !== args.request.score) return undefined;
  if (
    Object.keys(result).some(
      (key) =>
        ![
          'op',
          'matchUpId',
          'matchUpStatus',
          'winningSide',
          'score',
          'matchUpFormat',
          // the call's own reasons, written by the ordinary fold (`writeStatusReasons`)
          'statusReasons',
          'notes',
        ].includes(key),
    )
  )
    return undefined;
  const writes = ops.filter((op) => op.op !== 'stampUpdatedAt');
  const arrival = writes[1];
  if (writes.length > 2 || (arrival && arrival.op !== 'setMatchUpDrawPositions')) return undefined;
  if (arrival) {
    const target = view.targets.winner;
    if (!target || arrival.matchUpId !== view.targets.winnerMatchUpId || arrival.matchUpId === result.matchUpId)
      return undefined;
    if (target.matchUpStatus !== TO_BE_PLAYED || target.hasBye || target.holdsResult || target.carriesExit)
      return undefined;
    if (Object.keys(arrival).some((key) => !['op', 'matchUpId', 'drawPositions'].includes(key))) return undefined;
  }
  // The phase compiler replaces these exact stamp obligations; an extra or missing effect must not disappear.
  const expected: OutcomeOp[] = [
    result,
    { op: 'stampUpdatedAt', entity: 'matchUp', id: result.matchUpId },
    ...(arrival ? [arrival, { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: arrival.matchUpId }] : []),
    { op: 'stampUpdatedAt', entity: 'structure', id: sourceStructureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: args.drawDefinition.drawId },
  ];
  if (ops.length !== expected.length) return undefined;
  if (
    ops.some((op, index) => {
      const wanted = expected[index];
      return op.op === 'stampUpdatedAt'
        ? wanted.op !== 'stampUpdatedAt' || op.entity !== wanted.entity || op.id !== wanted.id
        : op !== wanted;
    })
  )
    return undefined;
  return { result, arrival: arrival as ArrivalOp | undefined, sourceStructureId, consumed: ops.length };
}

/** Execute only a previously certified complete program, preserving each writer's clock and notice boundary. */
export function applyTemporalPhases(
  args: BuildViewArgs,
  phases: TemporalPhases,
  shape: PlanShape,
  effects: { notices: NoticeEffects; topics: string[] } = { notices: liveNoticeEffects, topics: getTopics().topics },
): ResultType {
  args = { ...args, event: noticeEvent(args) };
  const { drawDefinition, tournamentRecord, event } = args;
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  const stored = new Map(args.matchUpsMap?.drawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
  const source = stored.get(phases.result.matchUpId);
  const destination = phases.arrival && stored.get(phases.arrival.matchUpId);
  if (!source || (phases.arrival && !destination)) return { error: INVALID_VALUES };
  if (args.force !== true) {
    const refusal = unmigratedProvenanceRefusal(source) ?? unmigratedProvenanceRefusal(destination);
    if (refusal) return refusal;
  }
  const tournamentId = tournamentRecord?.tournamentId;
  const result = applyOutcomeOps(drawDefinition, [phases.result], undefined, {
    phase: 'ordinary-result',
  });
  if (result.error) return { error: INVALID_VALUES, info: result.error };
  if (effects.topics.includes(UPDATE_INCONTEXT_MATCHUP)) deferResult(source.matchUpId, args, effects.notices);
  const announce = (matchUp: MatchUp, context: string) =>
    modifyMatchUpNotice(
      { drawDefinition, tournamentId, eventId: event?.eventId, event, matchUp, context },
      effects.notices,
    );
  announce(source, 'modifyMatchUpScore');
  if (phases.arrival && destination) {
    const placed = applyOutcomeOps(drawDefinition, [phases.arrival], undefined, { phase: 'ordinary-arrival' });
    if (placed.error) return { error: INVALID_VALUES, info: placed.error };
    announce(destination, 'assignMatchUpDrawPosition');
  }
  const action = scoredTimeAction(source);
  if (action === 'initialize') {
    source.schedule ??= {};
    source.schedule.scoredTime = new Date(
      effects.notices.readClock({ kind: 'scoredTime', target: source }),
    ).toISOString();
  } else if (action === 'clear') deleteScheduleAttributes(source, 'scoredTime');
  return planResult(shape, [phases.result]);
}

/** Track the stored result across the whole call, including a withdrawal clearing a different matchUp's winner. */
function resultSnapshots(ops: OutcomeOp[], stored: Map<string, MatchUp>) {
  const before = new Map<string, string>();
  const capture = (id: string) => {
    const matchUp = stored.get(id);
    if (matchUp && !before.has(id)) before.set(id, resultValue(matchUp));
  };
  for (const op of ops) {
    if ('matchUpId' in op && op.matchUpId) capture(op.matchUpId);
    if (op.op === 'withdrawBye') op.clearedWinnerIds?.forEach(capture);
    if (op.op === 'stampUpdatedAt' && op.entity === 'matchUp') capture(op.id);
  }
  return before;
}

/**
 * The outcome pipeline, v2: APPLY (executor plan § 3.1 step 4, § 3.4). A call v2 owns is written here and v1 is
 * not asked: the plan's ops are folded into the STORED draw by `applyOutcomeOps`, the one reducer the working view and
 * the `differential` shadow apply use, so what lands is what the plan said and what the shadow comparison has held equal
 * to v1's write (F3). Stamps are ops, and the reducer records each in the call's ledger, so the notices below, written
 * by v1's own notice functions, stamp nothing twice (F2 (i)).
 *
 * Nothing is refused here. Every refusal was decided before the first op (§ 2), and the same ops were folded into the
 * working view's copies before this ran, so an id they name is in the draw.
 *
 * MatchUp and assignment notices carry the identity of their owner. Subscribers to in-context results receive
 * the final tournament-backed view of each changed result, once per matchUp. A writer label is diagnostic.
 */
export function applyOwnedPlan({
  shape,
  args,
  ops: completedOps,
  route,
}: {
  args: BuildViewArgs;
  ops: OutcomeOp[];
  shape: PlanShape;
  route?: Route;
}): ResultType {
  args = { ...args, event: noticeEvent(args) };
  const { drawDefinition, tournamentRecord, event } = args;
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  const { prefix: ops, cleanup } = splitScoredTimeCleanup(completedOps);
  const stored = new Map(args.matchUpsMap?.drawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));
  const first = ops.find((op): op is ResultOp => op.op === 'setMatchUpResult' && !!op.dualTally?.teamFirst);
  const timed = first && stored.get(first.matchUpId)?.schedule?.scoredTime;
  const cleanupTargets = cleanup.flatMap(({ matchUpId }) => {
    const matchUp = stored.get(matchUpId);
    return matchUp ? [matchUp] : [];
  });
  if (cleanupTargets.length !== cleanup.length) return { error: INVALID_VALUES };
  const before = getTopics().topics.includes(UPDATE_INCONTEXT_MATCHUP)
    ? resultSnapshots(completedOps, stored)
    : undefined;
  // A recorded manual placement uses this reducer too. The scoring contract belongs to outcome calls.
  const assignments = args.request?.matchUpId ? plannedAssignmentSnapshot(drawDefinition, completedOps) : undefined;
  const applied = applyOutcomeOps(drawDefinition, completedOps, undefined, {
    bindResultInputs: true,
    refuseUnmigrated: args.force !== true,
  });
  if (applied.error) return { error: INVALID_VALUES, info: applied.error };

  const deferChangedResult = (matchUpId: string) => {
    const previous = before?.get(matchUpId);
    const matchUp = stored.get(matchUpId);
    if (previous !== undefined && matchUp && resultValue(matchUp) !== previous) {
      before?.delete(matchUpId);
      deferResult(matchUpId, args);
    }
  };

  const tournamentId = tournamentRecord?.tournamentId;
  // a matchUp given its result and then a position (that next matchUp): its last notice is the placement's
  const lastWrites = new Map(ops.flatMap((op) => ('matchUpId' in op && op.matchUpId ? [[op.matchUpId, op]] : [])));
  const placedLast = new Set(
    [...lastWrites].flatMap(([matchUpId, op]) => (op.op === 'setMatchUpDrawPositions' ? [matchUpId] : [])),
  );
  // ...or a BYE's withdrawal visiting it after a quiet result write (an unwind's branch writes DOUBLE_ELIMINATION's
  // Backdraw final back to be played, then the walk from the unfillable seat visits it): v1's buffer keeps the
  // withdrawal's diagnostic name, `removeDrawPosition-<n>`.
  const unbyedLast = new Set(
    [...lastWrites].flatMap(([matchUpId, op]) =>
      op.op === 'setMatchUpDrawPositions' && op.withdrawnByePosition ? [matchUpId] : [],
    ),
  );
  // ...or a BYE written after its result and origin (a held exit's landing the unfillable seat's BYE takes): the BYE's
  const byedLast = new Set(
    [...lastWrites].flatMap(([matchUpId, op]) => (op.op === 'setMatchUpBye' ? [matchUpId] : [])),
  );
  // a line given a finishing number by another line's write is announced as v1's `modifyMatchUpScore` announces it
  const resulted = new Set(
    ops.flatMap((op) =>
      op.op === 'setMatchUpResult' || op.op === 'setMatchUpNotes' || op.op === 'setOrderOfFinish' ? [op.matchUpId] : [],
    ),
  );
  const byes = new Set(ops.flatMap((op) => (op.op === 'setMatchUpBye' ? [op.matchUpId] : [])));
  // a swap's relabel in a later round: v1's `exchangePathPositions` announces each matchUp as `swapWinnerLoser`
  const exchanged = new Set(ops.flatMap((op) => (op.op === 'exchangeDrawPositions' ? [op.matchUpId] : [])));
  // a carry recorded beside a BYE it passed: the BYE matchUp's state is not rewritten, so v1's `progressExitStatus`
  // announces the entry itself (`recordCarryBesideBye`)
  const relayed = new Set(ops.flatMap((op) => (op.op === 'mergeSideExitProvenance' ? [op.matchUpId] : [])));
  const removed = new Map(
    ops.flatMap((op) =>
      op.op === 'setMatchUpDrawPositions' && op.removedDrawPosition && !op.placedDrawPosition
        ? [[op.matchUpId, op.removedDrawPosition] as const]
        : [],
    ),
  );
  const unbyed = withdrawnByeNotices(ops);
  const advanced = advanceNotices(ops);
  const released = releasedNotices(ops);
  const advancedLast = lastAdvances(ops);
  const tallyMatchUpId = tallyNoticeTarget(ops, args);
  // A changed tally is delivered before the changed line. The score
  // writes themselves still announce the line first.
  if (first) deferChangedResult(first.matchUpId);
  const settled = namedWriters(ops);
  if (first && timed && !stored.get(first.matchUpId)?.schedule?.scoredTime)
    settled.set(first.matchUpId, 'reconcileScoredTimes');
  for (const step of nativeNoticeSteps(ops, args.request?.matchUpId, stored, settled)) {
    if (step.kind === 'assignments') {
      announceAssignmentBoundary(step, args);
      continue;
    }
    const matchUpId = step.matchUpId;
    const matchUp = stored.get(matchUpId);
    if (!matchUp) continue;
    if (step.kind !== 'modify') {
      announceWriteBoundary(step, matchUp, args, tallyMatchUpId, deferChangedResult);
      continue;
    }
    // Keep the removal's diagnostic label unless a later result superseded it.
    const removedPosition = resulted.has(matchUpId) ? undefined : removed.get(matchUpId);
    const unbyedPosition = resulted.has(matchUpId) && !unbyedLast.has(matchUpId) ? undefined : unbyed.get(matchUpId);
    modifyMatchUpNotice({
      // v1's writers name themselves: the call's result is `modifyMatchUpScore`'s, a winner's seat in the next matchUp
      // is `assignMatchUpDrawPosition`'s (`directWinner`), a FIRST_MATCHUP reservation's matchUp `setMatchUpStatusBye`'s
      context:
        settled.get(matchUpId) ??
        (byedLast.has(matchUpId) && resulted.has(matchUpId) ? 'setMatchUpStatusBye' : undefined) ??
        noticeContext(matchUpId, removedPosition, unbyedPosition, {
          resulted: placedLast.has(matchUpId) ? new Set<string>() : resulted,
          byes,
          exchanged,
          relayed,
          advanced,
          advancedLast,
          released,
        }),
      eventId: event?.eventId,
      tournamentId,
      drawDefinition,
      matchUp,
      event,
    });
  }
  announceRecorded(ops, args, stored);
  if (assignments) announceChangedAssignments(assignments, args);
  announceScoredTimeCleanup(cleanupTargets, args);
  if (before) for (const id of before.keys()) deferChangedResult(id);
  return planResult(shape, ops, route, stored);
}

/**
 * the tournaments and topics the copy's writes marked modified, marked again in their order, before the notices: one
 * raised again marks only what its payload now names
 */
function markRecorded(marks: { tournamentIds: string[]; topics: string[] } | undefined, tournamentId?: string) {
  if (!marks?.tournamentIds.length || !marks.topics.length) return;
  const named = (value: string | undefined, unnamed: string) => (value === unnamed ? undefined : value);
  const { tournamentIds, topics } = marks;
  for (let at = 0; at < Math.max(tournamentIds.length, topics.length); at++)
    markModified(
      named(tournamentIds[Math.min(at, tournamentIds.length - 1)], UNNAMED_TOURNAMENT) ?? tournamentId,
      named(topics[Math.min(at, topics.length - 1)], UNANNOUNCED_WRITE),
    );
}

/**
 * RECORDED: the notices the double-exit module and the settle passes buffered on the working copy,
 * raised again in their order on the stored record: each payload as recorded, carrying the stored entity. The stamps
 * are among the ops, so nothing is stamped here.
 */
function announceRecorded(ops: OutcomeOp[], args: BuildViewArgs, stored: Map<string, MatchUp>) {
  const { drawDefinition, tournamentRecord, event } = args;
  if (!drawDefinition) return;
  const tournamentId = tournamentRecord?.tournamentId;
  for (const op of ops) {
    if (op.op !== 'announceRecorded') continue;
    markRecorded(op.marks, tournamentId);
    for (const { topic, key, fields } of op.notices) {
      if (topic === UPDATE_INCONTEXT_MATCHUP) continue;
      let structureId = fields.structureId;
      let entity: unknown;
      if (topic === MODIFY_MATCHUP) {
        entity = stored.get(key);
        structureId = resolveStructureId(drawDefinition, key) ?? structureId;
      } else if (topic === MODIFY_DRAW_DEFINITION) {
        entity = drawDefinition;
        structureId ??= resolveStructureId(drawDefinition, args.request?.matchUpId);
      } else {
        recordAssignmentNotice(drawDefinition, key);
        const { structure } = findStructure({ drawDefinition, structureId: key });
        entity = getPositionAssignments({ structure }).positionAssignments;
        structureId = key;
      }
      const payload = {
        ...fields,
        [RECORDED_ENTITY[topic]]: entity,
        tournamentId: tournamentId ?? fields.tournamentId,
        eventId: event?.eventId ?? fields.eventId,
        drawId: drawDefinition.drawId,
        structureId,
      };
      addNotice({ topic, key: heldNoticeKey(key, payload.tournamentId), payload });
    }
  }
}

/** The tally precedes its own result notice; a TEAM line may have announced its result already. */
function tallyNoticeTarget(ops: OutcomeOp[], args: BuildViewArgs): string | undefined {
  if (!ops.some((op) => op.op === 'setParticipantResults')) return undefined;
  return (
    ops.find((op): op is ResultOp => op.op === 'setMatchUpResult' && !!op.dualTally)?.matchUpId ??
    args.request.matchUpId
  );
}

type NativeNoticeStep =
  | { kind: 'ensure' | 'score'; matchUpId: string; rank: number; score: ResultOp }
  | { kind: 'modify'; matchUpId: string; rank: number }
  | { kind: 'position'; matchUpId: string; rank: number; position: ArrivalOp }
  | {
      kind: 'assignments';
      announcesSeed?: boolean;
      matchUpId?: never;
      structureId: string;
      rank: number;
    };

/** Preserve last-write order within each topic, while retaining genuine earlier score boundaries. */
function nativeNoticeSteps(
  ops: OutcomeOp[],
  sourceId: string | undefined,
  stored: Map<string, MatchUp>,
  settled: Map<string, string>,
): NativeNoticeStep[] {
  const steps: NativeNoticeStep[] = [];
  const last = new Map<string, NativeNoticeStep>();
  // removeDirectedParticipants scores the call's own matchUp before withdrawing its directed positions.
  const lineSource = !!stored.get(sourceId ?? '')?.collectionId;
  const sourceFirst =
    !lineSource && ops.some((op) => op.op === 'setMatchUpResult' && op.matchUpId === sourceId && op.removesWinningSide);
  const sourceIndex = ops.findIndex((op) => op.op === 'setMatchUpResult' && op.matchUpId === sourceId);
  ops.forEach((op, index) => {
    const matchUpId = noticeMatchUpId(op);
    if (matchUpId) last.set(matchUpId, { kind: 'modify', matchUpId, rank: index * 3 + 2 });
    if (op.op !== 'setMatchUpResult' || op.announcedAs || op.settlesAfterAwards) return;
    if (op.ensuredSides || op.dualTally?.sides)
      steps.push({ kind: 'ensure', matchUpId: op.matchUpId, rank: index * 3, score: op });
    steps.push({ kind: 'score', matchUpId: op.matchUpId, rank: index * 3 + 1, score: op });
  });
  ops.forEach((op, index) => {
    if (
      op.op !== 'clearMatchUpBye' ||
      !ops
        .slice(index + 1)
        .some(
          (next) =>
            ['setMatchUpResult', 'setMatchUpBye', 'clearMatchUpBye', 'setMatchUpDrawPositions'].includes(next.op) &&
            'matchUpId' in next &&
            next.matchUpId === op.matchUpId,
        )
    )
      return;
    steps.push({
      kind: 'position',
      matchUpId: op.matchUpId,
      rank: index * 3 + 2,
      position: {
        op: 'setMatchUpDrawPositions',
        matchUpId: op.matchUpId,
        drawPositions: stored.get(op.matchUpId)?.drawPositions ?? [],
        withdrawnByePosition: op.drawPosition,
      },
    });
  });
  ops.forEach((op, index) => {
    if (
      op.op !== 'setMatchUpDrawPositions' ||
      index * 3 + 2 === last.get(op.matchUpId)?.rank ||
      !ops.slice(index + 1).some((next) => laterPositionNotice(op, next))
    )
      return;
    if (
      op.clearsScore ||
      op.removedDrawPosition ||
      op.withdrawnByePosition ||
      op.releasedDrawPosition ||
      op.announcesContext === false ||
      op.advancesThroughBye
    )
      steps.push({
        kind: 'position',
        matchUpId: op.matchUpId,
        rank: positionNoticeRank(op, index, ops, steps, stored),
        position: op,
      });
  });
  if (lineSource && sourceIndex > 0) {
    // scoreModification removes directed participants through an initial line write, then writes the line again.
    const initialLine = steps.find((step) => step.kind === 'score' && step.matchUpId === sourceId);
    if (initialLine) steps.push({ ...initialLine, rank: -2 });
  }
  const ordered = [...steps, ...last.values(), ...assignmentNoticeSteps(ops)];
  if (sourceFirst)
    for (const step of ordered) {
      if (step.matchUpId === sourceId) {
        step.rank = -1;
        if (step.kind === 'ensure') step.rank = -3;
        else if (step.kind === 'score') step.rank = -2;
      }
    }
  // A team withdrawn from both seats releases its winner before the
  // line-up at the loser's seat, even though line-ups are prepared first.
  let reconcileRank = ops.length * 3;
  if (sourceFirst && sourceId && stored.get(sourceId)?.matchUpStatus === NOT_PLAYED) {
    for (const step of ordered) {
      if (step.kind === 'modify' && settled.get(step.matchUpId) === 'removeDirectedLoser') step.rank = reconcileRank++;
    }
  }
  for (const [matchUpId] of stored) {
    const notice = last.get(matchUpId);
    if (notice && settled.get(matchUpId) === 'reconcileScoredTimes') notice.rank = reconcileRank++;
  }
  return ordered.sort((a, b) => a.rank - b.rank);
}

/** Retain actual earlier withdrawals; a superseded plain advance keeps its final writer's identity. */
function laterPositionNotice(op: ArrivalOp, next: OutcomeOp): boolean {
  if (!('matchUpId' in next) || next.matchUpId !== op.matchUpId) return false;
  if (next.op === 'setMatchUpResult' || next.op === 'setMatchUpBye') return true;
  const withdrawal = !!(op.clearsScore || op.removedDrawPosition || op.withdrawnByePosition || op.releasedDrawPosition);
  return withdrawal && (next.op === 'clearMatchUpBye' || next.op === 'setMatchUpDrawPositions');
}

/** A removal announces this round before resetting the later rounds that its position had reached. */
function positionNoticeRank(
  op: ArrivalOp,
  index: number,
  ops: OutcomeOp[],
  steps: NativeNoticeStep[],
  stored: Map<string, MatchUp>,
): number {
  const downstream = new Set<string>();
  for (
    let id = stored.get(op.matchUpId)?.winnerMatchUpId;
    id && !downstream.has(id);
    id = stored.get(id)?.winnerMatchUpId
  )
    downstream.add(id);
  const preceding =
    op.clearsScore &&
    steps.find(
      (step) =>
        step.kind === 'score' &&
        step.rank < index * 3 &&
        step.score.matchUpStatus === TO_BE_PLAYED &&
        downstream.has(step.matchUpId),
    );
  if (!op.clearsScore) return index * 3 + 2;
  // The child's loser-seat withdrawal precedes its score in the fold, but is nested inside this removal.
  const previousResult = ops
    .slice(0, preceding ? Math.floor(preceding.rank / 3) : index)
    .findLastIndex((write) => write.op === 'setMatchUpResult');
  return (previousResult + 1) * 3 - 0.5;
}

/** Position writers announce their structure when they return, at the program's explicit boundary. */
function assignmentNoticeSteps(ops: OutcomeOp[]): NativeNoticeStep[] {
  return ops.flatMap((op, index): NativeNoticeStep[] => {
    if (!announcesAssignments(op)) return [];
    let boundary = index;
    if (op.op === 'assignBye') {
      const byeIndex = ops.findIndex(
        (next, at) => at > index && next.op === 'setMatchUpBye' && next.matchUpId === op.matchUpId,
      );
      if (byeIndex >= 0) boundary = byeIndex;
    }
    // Legacy withdrawal programs without an explicit return marker retain their declared final boundary.
    if (op.op === 'withdrawBye') boundary += ops.length;
    return [
      {
        kind: 'assignments',
        ...(op.op === 'announcePositionAssignments' && op.announcesSeed && { announcesSeed: true }),
        structureId: op.structureId,
        rank: boundary * 3 + 2.5,
      },
    ];
  });
}

/** A real placement/removal may announce before a later score supersedes its keyed notice. */
function announcePositionBoundary(
  op: ArrivalOp,
  matchUp: MatchUp,
  { drawDefinition, tournamentRecord, event }: Pick<BuildViewArgs, 'drawDefinition' | 'tournamentRecord' | 'event'>,
): void {
  modifyMatchUpNotice({
    drawDefinition,
    matchUp,
    tournamentId: tournamentRecord?.tournamentId,
    event,
    context: positionBoundaryContext(op),
  });
}

function positionBoundaryContext(op: ArrivalOp): string {
  if (op.removedDrawPosition) return `removeSubsequentDrawPosition-${op.removedDrawPosition}`;
  if (op.withdrawnByePosition) return `removeDrawPosition-${op.withdrawnByePosition}`;
  if (op.releasedDrawPosition) return 'releaseAdvancedDrawPosition';
  return op.advancesThroughBye ? 'advanceWinner' : 'assignMatchUpDrawPosition';
}

function noticeMatchUpId(op: OutcomeOp): string | undefined {
  if (op.op === 'clearPosition') return op.releasedWinnerMatchUpId;
  return op.op === 'setMatchUpResult' ||
    op.op === 'setMatchUpNotes' ||
    op.op === 'setMatchUpDrawPositions' ||
    op.op === 'setMatchUpBye' ||
    op.op === 'mergeSideExitProvenance' ||
    op.op === 'setSideExitProvenance' ||
    op.op === 'clearMatchUpBye' ||
    (op.op === 'setSideLineUp' && !op.quiet) ||
    op.op === 'setOrderOfFinish' ||
    op.op === 'exchangeDrawPositions'
    ? op.matchUpId
    : undefined;
}

/** A dual ensures its line-ups before tallying. A score boundary may defer a changed result for delivery. */
function announceWriteBoundary(
  step: Extract<NativeNoticeStep, { kind: 'ensure' | 'score' | 'position' }>,
  matchUp: MatchUp,
  { drawDefinition, tournamentRecord, event }: BuildViewArgs,
  tallyMatchUpId: string | undefined,
  deferChangedResult: (id: string) => void,
): void {
  if (!drawDefinition) return;
  if (step.kind === 'position') {
    announcePositionBoundary(step.position, matchUp, { drawDefinition, tournamentRecord, event });
    return;
  }
  if (step.kind === 'score' && step.matchUpId === tallyMatchUpId) {
    modifyDrawNotice({
      drawDefinition,
      eventId: event?.eventId,
      tournamentId: tournamentRecord?.tournamentId,
      structureId: resolveStructureId(drawDefinition, step.matchUpId),
    });
  }
  if (step.kind === 'score') deferChangedResult(step.matchUpId);
  modifyMatchUpNotice({
    drawDefinition,
    tournamentId: tournamentRecord?.tournamentId,
    event,
    matchUp,
    context: step.kind === 'ensure' ? 'ensureSidLineUps' : 'modifyMatchUpScore',
  });
}

function planResult(shape: PlanShape, ops: OutcomeOp[], route?: Route, stored?: Map<string, MatchUp>): ResultType {
  const tally = ops.find((op): op is ResultOp => op.op === 'setMatchUpResult' && !!(op.dualTally ?? op.manualDualId));
  // A manual line takes nothing back from the next dual. The score and
  // values routes still report the score entered directly on this dual.
  if (tally?.manualDualId && !tally.reportsDualScore && route !== 'only-score' && route !== 'apply-values')
    return { ...SUCCESS };
  const tieMatchUpResult = dualTallyResult(tally, stored);
  const connectedStructures = ops.some((op) => op.op === 'setMatchUpResult' && op.connectedStructures) || undefined;
  // a winner's route returns the context `directParticipants` builds, a final's included, which carries something only
  // for an exit: empty
  if (route === 'remove-directed') {
    const result = {
      ...SUCCESS,
      connectedStructures,
      ...(ops.some((op) => op.op === 'clearPosition' && op.qualifierRemoved) && { qualifierRemoved: true }),
      ...(ops.some((op) => op.op === 'setMatchUpResult' && op.returnsQualifierRemoved)
        ? { qualifierRemoved: undefined }
        : {}),
    };
    return result;
  }
  if (shape !== 'direction') return { ...SUCCESS, ...tieMatchUpResult };
  const placed = ops.some((op) => op.op === 'assignPosition' && op.qualifierPlaced);
  return {
    ...SUCCESS,
    ...tieMatchUpResult,
    ...(connectedStructures && { connectedStructures }),
    ...(placed && { qualifierPlaced: true }),
    ...(ops.some((op) => op.op === 'relabelPosition' && op.qualifierReplaced) && { qualifierReplaced: true }),
    context: {},
  };
}

/** Final stored-order cleanup announces real context after ordinary writers and assignments. */
function announceScoredTimeCleanup(matchUps: MatchUp[], { drawDefinition, tournamentRecord, event }: BuildViewArgs) {
  for (const matchUp of matchUps)
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      context: 'reconcileScoredTimes',
      eventId: event?.eventId,
      drawDefinition,
      matchUp,
      event,
    });
}

/** The diagnostic label follows the last BYE or advancement on this matchUp. */
function lastAdvances(ops: OutcomeOp[]) {
  const advanced = new Set<string>();
  for (const op of ops) {
    if (op.op === 'setMatchUpBye') advanced.delete(op.matchUpId);
    else if (op.op === 'setMatchUpDrawPositions' && op.advancesThroughBye) advanced.add(op.matchUpId);
  }
  return advanced;
}

/** C26: a later ordinary awardee placement replaces an earlier BYE advance's notice. */
function advanceNotices(ops: OutcomeOp[]): Set<string> {
  const advanced = new Set<string>();
  for (const op of ops) {
    if (op.op === 'setMatchUpDrawPositions' && op.advancesThroughBye) advanced.add(op.matchUpId);
    else if (plainPlacement(op)) advanced.delete(op.matchUpId);
  }
  return advanced;
}

/**
 * a positions write that places plainly: announced, with no withdrawal, removal or advance through a BYE named on it (a
 * release names none of those either, and is read here only where a release's own name was not asked first)
 */
const plainPlacement = (op: OutcomeOp): op is Extract<OutcomeOp, { op: 'setMatchUpDrawPositions' }> =>
  op.op === 'setMatchUpDrawPositions' &&
  op.announcesContext !== false &&
  !op.advancesThroughBye &&
  !op.withdrawnByePosition &&
  !op.removedDrawPosition;

/**
 * An awardee's position released: v1's `releaseAdvancedDrawPosition` names the matchUp, unless a plain placement writes it
 * after the release (the awardee sent on again as a carry lands): then the placement's name, as v1's buffer keeps it
 */
function releasedNotices(ops: OutcomeOp[]): Set<string> {
  const released = new Map<string, number>();
  for (const op of ops) {
    if (op.op !== 'setMatchUpDrawPositions') continue;
    if (op.releasedDrawPosition) released.set(op.matchUpId, op.releasedDrawPosition);
    else if (
      (op.announcesContext === false &&
        !op.advancesThroughBye &&
        !op.withdrawnByePosition &&
        !op.removedDrawPosition &&
        op.drawPositions.includes(released.get(op.matchUpId) ?? 0)) ||
      plainPlacement(op)
    )
      // A produced award quietly seats the same released participant again; its assignment is the last writer too.
      released.delete(op.matchUpId);
  }
  return new Set(released.keys());
}

/**
 * A line returns its team's score and any winner. When a line is marked
 * NOT_PLAYED the reply can include 0–0 and removal of the inherited
 * format even though the unplayed team match stores neither.
 */
function dualTallyResult(tally?: ResultOp, stored?: Map<string, MatchUp>) {
  if (!tally || tally.dualTally?.unreturned) return {};
  const kept = tally.manualDualId ?? (tally.dualTally?.keepsDecision ? tally.matchUpId : undefined);
  if (kept) return { tieMatchUpResult: { ...SUCCESS, score: structuredClone(stored?.get(kept)?.score) } };
  return {
    tieMatchUpResult: {
      ...SUCCESS,
      score: tally.dualTally?.unplayedReply?.score ?? tally.score,
      removeWinningSide: false,
      tieFormatRemoved: tally.dualTally?.unplayedReply?.tieFormatRemoved,
      winningSide: tally.winningSide,
    },
  };
}

/**
 * The structures whose assignments the ops change: a loser placed across a link, or a reserved seat, announced once
 * (v1's `directLoser`, `assignDrawPositionBye`); and a seat an unwind visits
 */
function announceAssignmentBoundary(
  { structureId, announcesSeed }: Extract<NativeNoticeStep, { kind: 'assignments' }>,
  { drawDefinition, tournamentRecord, event }: BuildViewArgs,
): void {
  if (!drawDefinition) return;
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return;
  modifyPositionAssignmentsNotice({
    stampOwner: true,
    drawDefinition,
    structure,
    tournamentId: tournamentRecord?.tournamentId,
    event,
  });
  if (announcesSeed)
    modifySeedAssignmentsNotice({
      drawDefinition,
      structure,
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
    });
}

/**
 * A BYE withdrawal names its position in the diagnostic writer label, unless
 * a seat is then advanced into the matchUp through a standing BYE, whose later notice v1's buffer keeps
 */
function withdrawnByeNotices(ops: OutcomeOp[]): Map<string, number> {
  const unbyed = new Map<string, number>();
  for (const op of ops) {
    if (op.op === 'clearMatchUpBye') unbyed.set(op.matchUpId, op.drawPosition);
    if (op.op === 'setMatchUpDrawPositions' && op.withdrawnByePosition)
      unbyed.set(op.matchUpId, op.withdrawnByePosition);
    // any later positions write (a seat advanced through the standing BYE, a loser placed through it (`unwoundThrough`),
    // a release emptying the BYE matchUp, an awardee sent on after the carry lands): its notice is the last
    else if (op.op === 'setMatchUpDrawPositions' || op.op === 'setMatchUpBye') unbyed.delete(op.matchUpId);
  }
  return unbyed;
}

function noticeContext(
  matchUpId: string,
  removedPosition: number | undefined,
  unbyedPosition: number | undefined,
  written: Parameters<typeof matchUpContext>[1],
): string {
  if (removedPosition) return `removeSubsequentDrawPosition-${removedPosition}`;
  if (unbyedPosition) return `removeDrawPosition-${unbyedPosition}`;
  return matchUpContext(matchUpId, written);
}

function matchUpContext(
  matchUpId: string,
  written: {
    resulted: Set<string>;
    byes: Set<string>;
    exchanged: Set<string>;
    relayed: Set<string>;
    advanced: Set<string>;
    advancedLast: Set<string>;
    released: Set<string>;
  },
): string {
  const { resulted, byes, exchanged, relayed, advanced, advancedLast, released } = written;
  if (resulted.has(matchUpId)) return 'modifyMatchUpScore';
  // When a BYE and an advance share a matchUp, retain the later diagnostic label.
  if (advanced.has(matchUpId) && (!byes.has(matchUpId) || advancedLast.has(matchUpId))) return 'advanceWinner';
  if (released.has(matchUpId)) return 'releaseAdvancedDrawPosition';
  if (relayed.has(matchUpId)) return 'progressExitStatus';
  if (exchanged.has(matchUpId)) return 'swapWinnerLoser';
  return byes.has(matchUpId) ? 'setMatchUpStatusBye' : 'assignMatchUpDrawPosition';
}

/**
 * The writers v1's notices name where they are not the matchUp's result: a settle pass's write (a withdrawn carry,
 * `reconcileScoredTimes`) and a team's line-up carried on (`directWinner`, `directLoser`) or written at its assignment
 * (`updateSidLineUp`). A matchUp's diagnostic label describes its last writer: a
 * result written after a line-up (a dual's exit carried onto the dual its losing team reached, whose own call writes it)
 * announces the matchUp as the result does.
 */
function namedWriters(ops: OutcomeOp[]) {
  const settled = new Map<string, string>();
  // a carry recorded beside the BYE a team's line-up is written on (a dual's passage): v1 records it after the
  // line-up, so the carry's notice is the matchUp's, with its event. Recorded BEFORE the line-up (a team's arrival at a
  // produced exit, its origin stamped as it is placed), the line-up is the last writer and names the notice
  const relayedAfter = (at: number, matchUpId: string) =>
    ops.some((op, index) => index > at && op.op === 'mergeSideExitProvenance' && op.matchUpId === matchUpId);
  for (const [at, op] of ops.entries()) {
    if ((op.op === 'mergeSideExitProvenance' || op.op === 'setSideExitProvenance') && op.announcedAs) {
      settled.set(op.matchUpId, op.announcedAs);
    } else if (op.op === 'setSideLineUp') {
      if (op.quiet || relayedAfter(at, op.matchUpId)) continue;
      settled.set(op.matchUpId, op.announcedAs);
    } else if (
      op.op === 'setMatchUpDrawPositions' &&
      op.advancesThroughBye &&
      settled.get(op.matchUpId) === 'withdrawProducedExits'
    ) {
      settled.delete(op.matchUpId);
    } else if (
      (op.op === 'setMatchUpBye' || op.op === 'setMatchUpDrawPositions') &&
      ['withdrawDisplacedCarry', 'assignDrawPositionBye-TEAM'].includes(settled.get(op.matchUpId) ?? '')
    ) {
      settled.delete(op.matchUpId);
    } else if (op.op === 'setMatchUpResult') {
      if (op.announcedAs) settled.set(op.matchUpId, op.announcedAs);
      else settled.delete(op.matchUpId);
    }
  }
  return settled;
}
