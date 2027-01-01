import { heldByPlayedLine, onlyUnassignedCallOffs } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { findOwed } from '@Mutate/matchUps/matchUpStatus/forwardWork';
import { validMatchUps } from '@Validators/validMatchUp';
import { enteredFrom, enteredWhereCarried } from './plan/heldByEnteredResult';
import { withDefaultCodes } from './plan/defaultCodes';

import { processCompetitionMatchUp } from '@Mutate/drawDefinitions/competition/processCompetitionMatchUp';
import {
  arrivedLineUpOps,
  carriedByeDualSides,
  emptiedLineOps,
  keptLineUpOps,
  reopenedTallyOps,
  storedSide,
  strandedPlayedLine,
} from './plan/teamPlan';
import { hasStaleDualScoredTime, hasStaleScoredTime } from '@Mutate/matchUps/matchUpStatus/reconcileScoredTimes';
import {
  changedReceiptRefusal,
  closedFeederRefusal,
  occupiedFeed,
  feederConflict,
  unmigratedProvenanceRefusal,
} from './provenanceWrite';
import { priorExitArrivals } from './plan/directionOps';
import { reservationSettleOps, withoutOwnSeatWrite } from './plan/reservationSettle';
import { separateResultFields, withResultFields } from './plan/schedulePlan';
import { notedDoubleExit } from './plan/notedDoubleExit';
import { applyOwnedPlan, applyTemporalPhases, compileTemporalPhases } from './apply';
import {
  blockedCorrection,
  carriedFeederRefusal,
  refuseOutcome,
  refuseSubmittedResult,
  refuseSubmittedBye,
  refuseTeamWinner,
  heldTeams,
  refuse,
  refuseClosedTeamFeed,
} from './refusals';
import { recordSettleEvent } from '@Mutate/matchUps/matchUpStatus/settleTelemetry';
import { PREDICTED_CALL, predictSettleWork, type SettleSite } from './settleWork';
import { unopposedAward } from './plan/withdrawal';
import {
  APPLY_VALUES,
  CLEAR_SCORE,
  REMOVE_DIRECTED,
  indexed,
  bareResultRequest,
  propagatesSingleExit,
} from './plan/planShared';
import { topLevelStructureId } from '@Mutate/notifications/drawNotifications';
import { createWorkingView, type WorkingView } from './overlay';
import { heldByEnteredResult, heldByWithdrawnAward } from './plan/heldByEnteredResult';
import { reservePendingSeat } from './plan/restoredReservation';
import { getCapturedClock } from '@Global/state/globalState';
import { freshByeCarry, planDirection } from './direction';
import { advanceAfterBye } from './plan/advanceAfterBye';
import { recordWholeCall } from './plan/recordedCall';
import { replayableEffectScope } from './effectScope';
import { isDoubleExit, isExit } from '@Validators/isExit';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { lineValidToScore, recordsLineAlone } from './plan/teamPlan';
import { withCapturedClock } from '@Tools/clock';
import { buildOutcomeView } from './view';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { holdsReasons, withCarriedReasons, withoutReasons, withReasons } from './plan/submittedReasons';
import { chooseRoute } from './route';
import { planOutcome } from './plan';
import { planWrite } from './write';

// constants and types
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT,
  MISSING_ASSIGNMENTS,
  RESULTS_DOWNSTREAM,
  INVALID_VALUES,
  CANNOT_CHANGE_WINNING_SIDE,
  MISSING_DRAW_POSITION,
  INCOMPATIBLE_MATCHUP_STATUS,
  DRAW_POSITION_ASSIGNED,
  INVALID_MATCHUP,
} from '@Constants/errorConditionConstants';
import {
  BYE,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  IN_PROGRESS,
  TO_BE_PLAYED,
  WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';
import type { OutcomeOp } from './ops';
import type {
  BuildViewArgs,
  DualCall,
  LandingView,
  OutcomePlan,
  PlanArgs,
  OutcomeRequest,
  OutcomeView,
  PlanShape,
  ProjectOutcome,
  RebuildView,
  Refusal,
  Route,
} from './types';

/**
 * THE SHAPES v2 OWNS (§ 3.7: one place, so reverting a slice's PR takes its shapes out). The local write, the
 * matchUp's own result with no winner before or after, no exit, nothing directed, no tally and no settle work.
 */
const DOUBLE_EXIT_ROUTE = 'double-exit';
const OWNED_SHAPES = new Set<PlanShape>(['local', 'direction']);

/**
 * With no one sent on, a new winner enters as on an open match. A
 * propagated BYE needs withdrawal only if this result alone reserves the seat.
 */
function afterNobodySentOn(view: OutcomeView): OutcomeView {
  const { existing, line, draw } = view;
  if (!draw.luckyBased || line || existing.winningSide || !isDoubleExit(existing.matchUpStatus)) return view;
  if (
    !view.isTeam &&
    view.targets.luckyPreFeed &&
    view.targets.loserTargetSeat?.byeFromPropagation &&
    !view.targets.sharedLoserBye
  )
    return view;
  return { ...view, existing: { ...existing, matchUpStatus: TO_BE_PLAYED } };
}

/**
 * A score with the other winner over a walkover, default or retirement is a match that was played, also where the call
 * names no status. Naming the other winner alone keeps the exit and changes who receives it.
 */
function playedWin(request: OutcomeRequest, view: OutcomeView): OutcomeRequest {
  const { matchUpStatus, winningSide, score } = request;
  const { existing } = view;
  const changes = !!winningSide && !!existing.winningSide && winningSide !== existing.winningSide;
  if (matchUpStatus || !changes || !score?.sets?.length || !isExit(existing.matchUpStatus)) return request;
  return { ...request, matchUpStatus: COMPLETED };
}

/**
 * The call planned against the view (§ 3.1 step 3): the route, the write on the matchUp and the direction, then the plan as ops behind the fail-closed allowlist, then the working view after them and
 * the settle passes' has-work predicates. A plan that leaves a pass work abstains `settle`.
 */
function planCall(args: BuildViewArgs, view: OutcomeView, composing?: Pick<PlanArgs, 'outerDual'>) {
  const call = planWithReasons(args, view, composing) ?? planSubmitted(args, view, composing);
  const { outcome, route, phases } = call;
  if (!outcome?.ops || outcome.recordedResult || !route || phases || !holdsReasons(args.request, view)) return call;
  const after = rebuildView(args, view, args.request)(outcome.ops, route)?.view;
  return { ...call, outcome: { ...outcome, ops: withCarriedReasons(args.request, view, outcome.ops, after) } };
}

/** A call with submitted reasons, planned as the same call without them. Undefined leaves it to be planned as it is. */
function planWithReasons(args: BuildViewArgs, view: OutcomeView, composing?: Pick<PlanArgs, 'outerDual'>) {
  const request = withoutReasons(args.request);
  const call = request && planSubmitted({ ...args, writeOnCopy: undefined, request }, view, composing);
  if (!call?.outcome?.ops || call.phases) return undefined;
  const ops = withReasons(args.request, view, call.outcome.ops);
  return ops && { ...call, outcome: { ...call.outcome, ops } };
}

/** A plan of the call's own, with the codes a scoring policy names for a default. */
function withPolicyCodes(rebuild: RebuildView, view: OutcomeView, outcome: OutcomePlan, route?: Route): OutcomePlan {
  if (!outcome.ops || outcome.recordedResult || !route || !view.draw.incompleteAssignmentCodes) return outcome;
  return { ...outcome, ops: withDefaultCodes(view, outcome.ops, rebuild(outcome.ops, route)?.view) };
}

function planSubmitted(args: BuildViewArgs, view: OutcomeView, composing?: Pick<PlanArgs, 'outerDual'>) {
  // v1's refusal of the call on a copy, where the recorder ran it whole and v1 refused
  let refusedOnCopy: ResultType | undefined;
  args = { ...args, clockFree: getCapturedClock() === undefined, request: playedWin(args.request, view) };
  // Check a submitted clear as it was sent. Only its plan takes
  // the status, score and winner from the standing lines.
  const restored = view.dualProjection?.onClear;
  if (restored) view = { ...view, releasedExit: restored };
  const planned = autoCalculated(args.request, view);
  const route = chooseRoute(planned, view);
  if (route === 'winner') view = afterNobodySentOn(view);
  // A replacement exit takes the lines that stand now. The writer must see
  // those points before it decides whether an unscored exit omits the score.
  const scored = view.newExitScore ? { ...planned, score: view.newExitScore } : planned;
  const plan = route ? planWrite(scored, view, route) : undefined;
  // A swap naming just the other winner keeps the original walkover or default.
  // Read its path through the BYE as for an explicit exit, including the links beyond it.
  const inherited =
    route === 'swap' &&
    !planned.matchUpStatus &&
    !planned.score &&
    planned.flags.propagateExitStatus &&
    (plan?.matchUpStatus === WALKOVER || plan?.matchUpStatus === DEFAULTED) &&
    freshByeCarry(view);
  const effective = inherited ? { ...planned, matchUpStatus: plan.matchUpStatus } : planned;
  if (inherited) view = buildOutcomeView({ ...args, request: effective });
  const direction = route ? planDirection(effective, view, route) : undefined;
  const conflict =
    conflictingArrival(args, view, route, effective, plan, direction) ?? linkedConflict(args, view, route, effective);
  if (conflict) return { refused: conflict };
  // Two exits converging in the next round must replace the standing single
  // exit. Check that receiver's stored keys before asking for any writes.
  if (
    !args.force &&
    !view.isTeam &&
    view.existing.matchUpStatus === TO_BE_PLAYED &&
    route === DOUBLE_EXIT_ROUTE &&
    direction?.converged
  ) {
    const { matchUpId } = direction.converged;
    const refused = unmigratedProvenanceRefusal(args.matchUpsMap?.drawMatchUps.find((m) => m.matchUpId === matchUpId));
    if (refused) return { refused };
  }
  const dual = dualCallFor(route, args, view);
  const heldLine = lineRefusal(effective, view, route);
  if (heldLine) return { refused: toResult(heldLine, args) };
  let refusedBeforeRecording: ResultType | undefined;
  const allowed = planOutcome({
    force: args.force,
    settles: carrySettles(args, view),
    recordDraws: args.recordDraws,
    clockFree: args.clockFree,
    tournamentRecord: args.tournamentRecord,
    drawDefinition: args.drawDefinition,
    rebuild: rebuildView(args, view, effective),
    project: projectOutcome(args, view),
    landing: landingView(args, view),
    outerDual: composing?.outerDual,
    step: planStep(args, view, composing),
    asPlayers: plannedAsPlayers(args, effective, view),
    recordWhole: composing
      ? undefined
      : () => {
          refusedBeforeRecording =
            changedReceiptRefusal(args, view, direction, plan) ??
            heldTeamMatchRefusal(args, view) ??
            damagedArrival(view, effective, route, direction) ??
            (!args.force ? occupiedFeed(view, effective, direction) : undefined) ??
            crowdedArrival(dual ?? { view, route, direction, request: effective }) ??
            refusedDual(dual) ??
            refusedCarry(args, effective, view) ??
            closedTeamFeed(args, dual ?? { request: effective, view, direction }) ??
            unresolvedFeed(args, view, route, effective);
          if (refusedBeforeRecording) return;
          return args.writeOnCopy && recordWholeCall(args, (refusal) => (refusedOnCopy = refusal));
        },
    dual,
    request: effective,
    write: plan,
    direction,
    route,
    view,
  });
  // the working view after the plan (§ 3.2), folded before anything is written to the stored objects it reads
  if (refusedBeforeRecording) return { refused: refusedBeforeRecording };
  const folded = allowed.ops ? finalizePlan({ args, view, ops: allowed.ops }) : undefined;
  if (folded && 'stranded' in folded) {
    const held = heldTeams(effective, view, folded.stranded);
    return { refused: toResult(standingTeamRefusal(args, view, held), args) };
  }
  if (folded && 'held' in folded) {
    const blocked = { ...view, correctionKindBlockedBy: folded.held };
    return { refused: toResult(blockedCorrection(effective, blocked), args) };
  }
  let outcome: OutcomePlan = allowed;
  if (allowed.ops)
    outcome =
      folded && 'ops' in folded && !folded.sites.length ? { ...allowed, ops: folded.ops } : { abstain: 'settle' };
  outcome = withPolicyCodes(rebuildView(args, view, effective), view, outcome, route);
  // The ordered phases cover the result and arrival only. A ratings update
  // must share the result's captured instant with the draw notice it issues.
  const phases =
    args.clockFree && outcome.ops && !view.draw.perMatchUpCompetition
      ? compileTemporalPhases({ args, view, route, ops: outcome.ops })
      : undefined;
  // Keep an exact phase program when available. Other native plans can use one
  // captured instant, just as they do inside an engine call.
  return { outcome, phases: phases && replayableEffectScope(args, phases) ? phases : undefined, route, refusedOnCopy };
}

// A played line on the other path still holds the teams. A refused change
// releases no called-off lines, so the original downstream refusal takes precedence.
function standingTeamRefusal(args: BuildViewArgs, view: OutcomeView, held: Refusal) {
  if (!view.isTeam || view.activeDownstream || !view.inContextDrawMatchUps?.some(onlyUnassignedCallOffs)) return held;
  const standing = buildOutcomeView(args, { keepCalledOffLines: true });
  const prior = standing.activeDownstream && refuseOutcome(args.request, standing);
  return prior && prior.row === held.row ? prior : held;
}

function unresolvedFeed(args: BuildViewArgs, view: OutcomeView, route: Route | undefined, request: OutcomeRequest) {
  const { targets, existing } = view;
  const winner = indexed(view, targets.winnerMatchUpId);
  const loser = indexed(view, targets.loserMatchUpId);
  if (!winner || !args.matchUpsMap) return;
  if ((view.isTeam || view.line) && loser?.matchUpStatus === BYE) {
    const held = enteredFrom(view, loser);
    if (held && view.releasedExit && isDoubleExit(existing.matchUpStatus))
      return { error: RESULTS_DOWNSTREAM, context: { blockingMatchUpId: held } };
    if (
      held &&
      !view.line &&
      existing.winningSide &&
      existing.winningSide === request.winningSide &&
      propagatesSingleExit(request) &&
      !targets.loserMatchUpCarriesSourceExit &&
      isExit(existing.matchUpStatus)
    ) {
      const matchUp = args.matchUpsMap.drawMatchUps.find((m) => m.matchUpId === request.matchUpId);
      return {
        error: CANNOT_CHANGE_WINNING_SIDE,
        context: { winningSide: request.winningSide, blockingMatchUpId: held, matchUp },
      };
    }
  }
  if (view.line) {
    // Reopening a BYE on a line would withdraw its team from an open
    // linked match. Keep the refusal the played line there gave on
    // that withdrawal, without first making it on a copy.
    if (
      request.matchUpStatus === BYE &&
      !request.flags.propagatingExit &&
      view.line.dualMatchUpStatus === BYE &&
      !view.line.autoCalcDisabled &&
      view.line.projectedStatus === TO_BE_PLAYED &&
      targets.winnerLink &&
      winner.matchUpStatus === TO_BE_PLAYED &&
      heldByPlayedLine(winner) &&
      !onlyUnassignedCallOffs(winner)
    ) {
      const dual = indexed(view, view.line.dualMatchUpId);
      const sent = dual?.sides?.find((side) => side.participantId)?.participantId;
      if (sent && winner.sides?.some((side) => side.participantId === sent))
        return toResult(heldTeams(request, view, winner.matchUpId), args);
    }
    return;
  }
  if (
    route === 'noop' &&
    isDoubleExit(existing.matchUpStatus) &&
    handBye(view, winner) &&
    winner.winnerMatchUpId &&
    Object.values(winner.sideExitProvenance ?? {}).some((mark) => mark.sourceMatchUpId === request.matchUpId)
  )
    return feederConflict(winner.winnerMatchUpId, args.matchUpsMap.drawMatchUps);
  if (
    route === 'swap' &&
    winner.winningSide &&
    !winner.sideExitProvenance &&
    isExit(existing.matchUpStatus) &&
    request.matchUpStatus === RETIRED &&
    existing.matchUpStatus !== RETIRED &&
    targets.loserMatchUpCarriesSourceExit
  )
    return toResult(blockedCorrection(request, { ...view, correctionKindBlockedBy: winner.matchUpId }), args);
  return undefined;
}

function handBye(view: OutcomeView, match: HydratedMatchUp) {
  if (match.matchUpStatus !== BYE) return false;
  const structure = view.drawDefinition?.structures?.find((s) => s.structureId === match.structureId);
  return structure && positionAssignmentsOf(structure)?.some((seat) => seat.bye && !seat.byeFromPropagation);
}

function closedArrival(view: OutcomeView, request: OutcomeRequest, receiver: HydratedMatchUp, next: HydratedMatchUp) {
  const carrying = propagatesSingleExit(request);
  if (carrying && handBye(view, receiver)) return receiver;
  if (!handBye(view, next)) return;
  if (carrying && receiver.sides?.some((s) => s.participantId)) return next;
  const previous = view.existing.matchUpStatus;
  if (
    isDoubleExit(previous) &&
    isDoubleExit(request.matchUpStatus) &&
    request.matchUpStatus !== previous &&
    Object.values(receiver.sideExitProvenance ?? {}).some((receipt) => isDoubleExit(receipt.previousMatchUpStatus))
  )
    return next;
  return undefined;
}

// Two independently linked rounds can share a final. Check the two
// existing receipts before either arrival can displace the other.
function linkedConflict(
  args: BuildViewArgs,
  view: OutcomeView,
  route: Route | undefined,
  request: OutcomeRequest,
): ResultType | undefined {
  const { targets, existing } = view;
  if (args.force || view.line || !args.matchUpsMap) return;
  if (view.isTeam) {
    // A carried exit can pass a BYE and meet another exit. The loser
    // link of that meeting still owns its receipt under a manual BYE.
    if (
      existing.matchUpStatus !== WALKOVER ||
      request.matchUpStatus !== RETIRED ||
      request.flags.propagateRetirementAsExit ||
      !request.flags.propagateExitStatus ||
      !existing.winningSide ||
      request.winningSide !== existing.winningSide ||
      !targets.loserMatchUpCarriesSourceExit
    )
      return;
    const relay = indexed(view, targets.loserMatchUpId);
    const meeting = indexed(view, relay?.winnerMatchUpId);
    const closed = indexed(view, meeting?.loserMatchUpId);
    if (
      relay?.matchUpStatus !== BYE ||
      !meeting ||
      !isDoubleExit(meeting.matchUpStatus) ||
      !closed ||
      !handBye(view, closed) ||
      !exitCarriedFrom({ matchUp: closed, sourceMatchUpId: meeting.matchUpId })
    )
      return;
    return {
      ...feederConflict(closed.matchUpId, args.matchUpsMap.drawMatchUps),
      context: { progressExitStatus: true },
    };
  }
  if (!targets.winnerLink || targets.source.roundNumber !== 1) return;
  const next = indexed(view, targets.winnerMatchUpId);
  if (!next || next.roundNumber !== 1) return;
  const receiver = indexed(view, targets.loserMatchUpId);
  if (!receiver || receiver.winnerMatchUpId !== next.matchUpId) return;
  const closed = closedArrival(view, request, receiver, next);
  if (closed) return feederConflict(closed.matchUpId, args.matchUpsMap.drawMatchUps);
  if (
    !propagatesSingleExit(request) ||
    !receiver.winningSide ||
    !existing.winningSide ||
    !isExit(existing.matchUpStatus)
  )
    return;
  if (
    route === APPLY_VALUES &&
    request.matchUpStatus !== existing.matchUpStatus &&
    !targets.loserMatchUpCarriesSourceExit
  )
    return toResult(blockedCorrection(request, { ...view, correctionKindBlockedBy: receiver.matchUpId }), args);
  // An unfixed feed fills the first vacancy. When the exiting player
  // arrived second, replaying its coded exit over the occupied first
  // place is an existing placement conflict.
  const losingSide = 3 - receiver.winningSide;
  const exiting = receiver.sides?.find((side) => side.sideNumber === losingSide);
  if (
    route === 'winner' &&
    existing.matchUpStatus === WALKOVER &&
    exiting?.drawPosition &&
    exiting.sideNumber === 2 &&
    receiver.sideStatusCodes?.[losingSide] &&
    targets.loserMatchUpCarriesSourceExit &&
    (request.winningSide !== existing.winningSide || request.matchUpStatus === DEFAULTED)
  )
    return feederConflict(receiver.matchUpId, args.matchUpsMap.drawMatchUps);
  return undefined;
}

// The planner has already tried to establish a single placement. A
// clear, or saving the source of a stale receipt, need not rely on it.
function damagedArrival(
  view: OutcomeView,
  request: OutcomeRequest,
  route?: Route,
  direction?: ReturnType<typeof planDirection>,
): ResultType | undefined {
  if (view.isTeam || view.line || (route !== 'winner' && route !== DOUBLE_EXIT_ROUTE)) return;
  if (view.group && !validMatchUps(view.group.matchUps)) return { error: INVALID_VALUES };
  const { loserMatchUpId, loserTargetDrawPosition } = view.targets;
  if (!loserMatchUpId) return;
  let target = indexed(view, loserMatchUpId);
  if (!target) return;
  if (route === DOUBLE_EXIT_ROUTE) {
    // A vacant position may lack an assignment. Without the position
    // itself there is nowhere to put a BYE across this link.
    if (
      view.targets.loserLink &&
      !loserTargetDrawPosition &&
      target.drawPositions?.length === 1 &&
      target.sides?.some((s) => s.participantId)
    )
      return { error: MISSING_DRAW_POSITION };
    return;
  }
  if (!direction?.loser?.arrives) return;
  // Older draws could award an empty seat and send its opponent on.
  // An incoming exit would undo that second path.
  if (direction.loser.carriedPast && target.winningSide) {
    const blockingMatchUpId = enteredFrom(view, indexed(view, target.loserMatchUpId));
    if (blockingMatchUpId) return { error: INCOMPATIBLE_MATCHUP_STATUS, context: { blockingMatchUpId } };
  }
  const seen = new Set<string>();
  while (target?.matchUpStatus === BYE && !seen.has(target.matchUpId)) {
    seen.add(target.matchUpId);
    target = indexed(view, target.winnerMatchUpId);
  }
  if (!target || target.winningSide || (target.matchUpStatus !== DEFAULTED && target.matchUpStatus !== WALKOVER))
    return;
  for (const receipt of Object.values(target.sideExitProvenance ?? {})) {
    if (receipt.matchUpStatus !== target.matchUpStatus || receipt.sourceMatchUpId === request.matchUpId) continue;
    const source = indexed(view, receipt.sourceMatchUpId);
    if (source?.matchUpStatus === COMPLETED && source.loserMatchUpId === target.matchUpId)
      return {
        error: INVALID_VALUES,
        info: `The exit on matchUp ${target.matchUpId} contradicts source matchUp ${source.matchUpId}.`,
      };
  }
  return undefined;
}

/**
 * An older correction can have left a match with places it cannot have: both of one feeder's, or a third. Nobody is sent
 * on into it. What such a draw still needs is a clear, which is not asked here.
 */
function crowdedArrival({
  view,
  route,
  direction,
  request,
}: Pick<DualCall, 'view' | 'route' | 'direction' | 'request'>) {
  const wonByBye = byeThatWon(view, request);
  if (view.draw.luckyBased) return wonByBye;
  if (route !== 'winner' && route !== DOUBLE_EXIT_ROUTE) return undefined;
  const places = (matchUp?: HydratedMatchUp) => matchUp?.drawPositions?.filter(Boolean) ?? [];
  const matchUps = view.inContextDrawMatchUps ?? [];
  const next = indexed(view, view.targets.winnerMatchUpId);
  const other = matchUps.find((m) => m.winnerMatchUpId === next?.matchUpId && m.matchUpId !== request.matchUpId);
  const taken = places(next).filter((position) => places(other).includes(position));
  if (next && other?.structureId === next.structureId && taken.length > 1) return { error: DRAW_POSITION_ASSIGNED };
  const { loserStructureId } = view.targets;
  const overfull = (m: HydratedMatchUp) => m.structureId === loserStructureId && places(m).length > 2;
  return loserStructureId && direction?.loser && matchUps.some(overfull) ? { error: INVALID_MATCHUP } : wonByBye;
}

/**
 * An older line result could decide a match that holds a BYE. While one stands beside a double exit, which player goes
 * on is not known, and the double exit keeps its kind until it is cleared.
 */
function byeThatWon(view: OutcomeView, { matchUpId, matchUpStatus }: OutcomeRequest): ResultType | undefined {
  if (!isDoubleExit(matchUpStatus) || !isDoubleExit(view.existing.matchUpStatus)) return undefined;
  const [won] = byesThatWon(view, matchUpId);
  return won && { error: INVALID_MATCHUP, info: `matchUp ${won.matchUpId} holds a BYE and a winner: clear it first.` };
}

/** The matches of the call's own round that hold a BYE and a winner. */
function byesThatWon(view: OutcomeView, matchUpId?: string): HydratedMatchUp[] {
  const own = indexed(view, matchUpId);
  return (view.inContextDrawMatchUps ?? []).filter(
    (m) =>
      m.structureId === own?.structureId &&
      m.roundNumber === own?.roundNumber &&
      !m.collectionId &&
      m.winningSide &&
      m.sides?.some((side) => side.bye),
  );
}

/**
 * Such a draw can always be cleared. The match is the BYE again, the BYE stands in no later match, and the clear is
 * planned on the draw that leaves.
 */
function clearWhereByeWon(args: BuildViewArgs, view: OutcomeView): ReturnType<typeof planCall> | undefined {
  const { request } = args;
  if (request.winningSide || request.matchUpStatus !== TO_BE_PLAYED || view.line) return undefined;
  const ops: OutcomeOp[] = byesThatWon(view, request.matchUpId).flatMap((won) => [
    { op: 'setMatchUpBye' as const, matchUpId: won.matchUpId },
    { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: won.matchUpId },
    ...withoutByeBeyond(view, won),
  ]);
  if (!ops.length) return undefined;
  const cleared = planStep(args, view)?.(ops, request);
  if (!cleared?.ops) return undefined;
  return {
    outcome: { ops: [...ops, ...cleared.ops], shape: cleared.shape },
    route: chooseRoute(request, view),
    refusedOnCopy: undefined,
    phases: undefined,
  };
}

function withoutByeBeyond(view: OutcomeView, won: HydratedMatchUp): OutcomeOp[] {
  const position = won.sides?.find((side) => side.bye)?.drawPosition;
  const ops: OutcomeOp[] = [];
  const seen = new Set<string>();
  let next = indexed(view, won.winnerMatchUpId);
  while (position && next && next.structureId === won.structureId && !seen.has(next.matchUpId)) {
    const { matchUpId, drawPositions } = next;
    seen.add(matchUpId);
    if (drawPositions?.includes(position)) {
      const left = drawPositions.filter((other) => other && other !== position);
      if (next.matchUpStatus === BYE) ops.push({ op: 'clearMatchUpBye', matchUpId, drawPosition: position });
      ops.push(
        { op: 'setMatchUpDrawPositions', matchUpId, drawPositions: left },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      );
    }
    next = indexed(view, next.winnerMatchUpId);
  }
  return ops;
}

function conflictingArrival(
  args: BuildViewArgs,
  view: OutcomeView,
  route: Route | undefined,
  effective: OutcomeRequest,
  plan: ReturnType<typeof planWrite>,
  direction: ReturnType<typeof planDirection>,
): ResultType | undefined {
  if (route === 'swap' && plan) {
    const blocker = heldByWithdrawnAward({ ...effective, matchUpStatus: plan.matchUpStatus }, view);
    if (blocker) return toResult(heldTeams(effective, view, blocker), args);
    const decider = playedDecider(view);
    if (decider)
      return toResult({ ...heldTeams(effective, view, decider.matchUpId), info: resultToSave(args, decider) }, args);
  }
  if ((route === 'winner' || view.releasedExit) && duplicateLoss(view, direction?.loser))
    return { error: EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT };
  return carriedFeederRefusal(effective, view, route, direction?.loser);
}

/**
 * Both players of a final can meet once more, and whether they do follows from who won it. A result entered there was
 * played, or meant to be. A corrected final takes it out of the draw, so it is cleared first, by whoever can save it.
 */
function playedDecider({ targets, inContextDrawMatchUps }: OutcomeView): HydratedMatchUp | undefined {
  if (!targets.winnerMatchUpId || targets.winnerMatchUpId !== targets.loserMatchUpId) return undefined;
  const decider = inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === targets.winnerMatchUpId);
  const open = [TO_BE_PLAYED, BYE, DEAD_RUBBER].includes(decider?.matchUpStatus ?? TO_BE_PLAYED);
  const carried = Object.values(decider?.sideExitProvenance ?? {}).some(Boolean);
  return open || carried ? undefined : decider;
}

function resultToSave({ tournamentRecord }: BuildViewArgs, matchUp: HydratedMatchUp): string {
  const { matchUpStatus, score, sides, winningSide } = matchUp;
  const participantId = sides?.find((side) => side.sideNumber === winningSide)?.participantId;
  const winner = tournamentRecord?.participants?.find((participant) => participant.participantId === participantId);
  const points = winningSide === 2 ? score?.scoreStringSide2 : score?.scoreStringSide1;
  const result = [matchUpStatus === COMPLETED ? undefined : matchUpStatus, points].filter(Boolean).join(' ');
  const won = winner?.participantName ? `, won by ${winner.participantName}` : '';
  return `The match these participants played next has a result: ${result || matchUpStatus}${won}. Note it if you want to keep it, then clear it first.`;
}

// A contradictory position change can leave the replacement loser
// occupying a different seat. Refuse before taking back either advance.
function duplicateLoss(view: OutcomeView, loser?: { arrives?: boolean; participantId?: string }) {
  const { targets, existing } = view;
  if (
    (view.isTeam && !view.releasedExit) ||
    view.line ||
    !existing.winningSide ||
    !loser?.arrives ||
    !loser.participantId ||
    !targets.loserStructureId ||
    !targets.loserTargetDrawPosition ||
    targets.loserStructureId === targets.source.structureId ||
    targets.winnerMatchUpId === targets.loserMatchUpId
  )
    return false;
  const previous = targets.sideParticipantIds[existing.winningSide === 1 ? 2 : 1];
  if (!previous || previous === loser.participantId || previous !== targets.loserTargetSeat?.participantId)
    return false;
  const target = view.drawDefinition?.structures?.find((s) => s.structureId === targets.loserStructureId);
  return positionAssignmentsOf(target)?.some(
    (a) => a.drawPosition !== targets.loserTargetDrawPosition && a.participantId === loser.participantId,
  );
}

// A correction may need both complete decisions, including the first
// decision's cleanup. Neither step can start another replacement or
// consult a writer. Both decisions are folded before either is applied.
function planStep(args: BuildViewArgs, view: OutcomeView, composing?: Pick<PlanArgs, 'outerDual'>): PlanArgs['step'] {
  if (composing) return;
  return (prefix, request, options = {}) => {
    const working = prefix.length ? projectOutcome(args, view, true)(prefix) : undefined;
    if (prefix.length && !working) return;
    const next: BuildViewArgs = {
      ...args,
      request,
      inContextDrawMatchUps: working?.inContextDrawMatchUps ?? view.inContextDrawMatchUps,
      drawDefinition: working?.drawDefinition ?? args.drawDefinition,
      matchUpsMap: working?.matchUpsMap ?? args.matchUpsMap,
      structural: view.structural,
      temporal: working?.temporal,
    };
    const rebuilt = buildOutcomeView(next);
    if (refuseOutcome(request, rebuilt)) return;
    const { outcome } = planCall(next, rebuilt, options);
    // the whole program's own cleanup clears a scored time, after its last write
    return outcome?.ops
      ? { ...outcome, ops: outcome.ops.filter(({ op }) => op !== 'clearMatchUpScoredTime') }
      : outcome;
  };
}

/** The call on a team match, planned from the start on the same draw with each team as one player. */
function plannedAsPlayers(
  args: BuildViewArgs,
  request: OutcomeRequest,
  { isTeam, releasedExit }: OutcomeView,
): PlanArgs['asPlayers'] {
  return () => {
    if (!args.drawDefinition || !isTeam) return undefined;
    // A played win moves the same teams whatever the line tally. Restore that tally on the team result.
    const played =
      releasedExit && request.winningSide ? { ...request, score: undefined, matchUpStatus: undefined } : request;
    const next = playerArgs(args, played, args.drawDefinition);
    const { outcome } = planSubmitted(next, buildOutcomeView(next));
    if (!outcome?.ops) return outcome;
    // more is still added to this plan, and the clean-up at its end follows from the whole
    return { ...outcome, ops: outcome.ops.filter(({ op }) => op !== 'clearMatchUpScoredTime') };
  };
}

function playerArgs(args: BuildViewArgs, request: OutcomeRequest, draw: DrawDefinition): BuildViewArgs {
  const drawDefinition = drawOfPlayers(draw);
  return {
    ...args,
    teamsAsPlayers: true,
    event: args.event && { ...args.event, eventType: SINGLES, tieFormat: undefined, tieFormatId: undefined },
    matchUpsMap: getMatchUpsMap({ drawDefinition }),
    inContextDrawMatchUps: undefined,
    writeOnCopy: undefined,
    structural: undefined,
    drawDefinition,
    request,
  };
}

/** A copy of the draw without lines. A match that they have only begun is still open, and has no points. */
function drawOfPlayers(drawDefinition: DrawDefinition): DrawDefinition {
  const copy = structuredClone(drawDefinition);
  copy.matchUpType = SINGLES;
  delete copy.tieFormat;
  const playersOnly = (structure: Structure) => {
    if (structure.matchUpType) structure.matchUpType = SINGLES;
    structuresOf(structure)?.forEach(playersOnly);
  };
  copy.structures?.forEach(playersOnly);
  for (const matchUp of getMatchUpsMap({ drawDefinition: copy }).drawMatchUps) {
    if (!matchUp.tieMatchUps) continue;
    delete matchUp.tieMatchUps;
    delete matchUp.tieFormat;
    delete matchUp.score;
    matchUp.matchUpType = SINGLES;
    if (matchUp.matchUpStatus === IN_PROGRESS && !matchUp.winningSide) matchUp.matchUpStatus = TO_BE_PLAYED;
  }
  return copy;
}

/**
 * A plan's composition point (`RebuildView`): the call's view with `ops` folded into a working view (§ 3.2), read again as
 * an outcome view, and the direction the route plans there. No hydration: the working view re-derives what the ops
 * touched from the call's own index (or projection), and the view is built on it with the call's map.
 */
function rebuildView(args: BuildViewArgs, view: OutcomeView, request: OutcomeRequest): RebuildView {
  return (ops, route) => {
    const working = projectOutcome(args, view)(ops);
    if (!working) return undefined;
    const rebuilt = buildOutcomeView({
      ...args,
      inContextDrawMatchUps: working.inContextDrawMatchUps,
      drawDefinition: working.drawDefinition,
      matchUpsMap: working.matchUpsMap,
      structural: view.structural,
      temporal: working.temporal,
    });
    return { view: rebuilt, direction: planDirection(request, rebuilt, route) };
  };
}

/** Fold only the supplied program; routing and source admission keep their original entry facts. */
function projectOutcome(args: BuildViewArgs, view: OutcomeView, completeStep = false): ProjectOutcome {
  return (prefix) => {
    if (!args.drawDefinition || !args.matchUpsMap || !view.inContextDrawMatchUps) return undefined;
    // A complete decision passes its temporal projection to the next.
    // A partial prefix cannot yet treat its timestamps as written.
    if (!completeStep && args.clockFree && prefix.some((op) => op.op === 'setMatchUpResult')) return undefined;
    const working = createWorkingView({
      clockFree: args.clockFree,
      inContextDrawMatchUps: view.inContextDrawMatchUps,
      structural: view.structural,
      tournamentRecord: args.tournamentRecord,
      drawDefinition: args.drawDefinition,
      matchUpsMap: args.matchUpsMap,
      event: args.event,
    });
    return working.apply(prefix).error ? undefined : working;
  };
}

/** A converged landing read as its own double exit's call on the cursor the prefix leaves (1b, L2). */
function landingView(args: BuildViewArgs, view: OutcomeView): LandingView {
  return (prefix, matchUpId, matchUpStatus) => {
    const working = projectOutcome(args, view)(prefix);
    if (!working) return undefined;
    const landing = buildOutcomeView({
      ...args,
      request: { flags: args.request.flags, matchUpId, matchUpStatus },
      inContextDrawMatchUps: working.inContextDrawMatchUps,
      drawDefinition: working.drawDefinition,
      matchUpsMap: working.matchUpsMap,
      structural: view.structural,
      temporal: working.temporal,
    });
    return landing.found ? { view: landing, working } : undefined;
  };
}

/**
 * The routing point (§ 3.1). A refusal is returned as the result the entry hands back, shaped as every other refusal is
 * (`error`, `info`, `context`). A call whose complete plan is a shape v2 owns is written by v2; any other is handed back
 * (`{}`), and the entry runs v1's writers on it.
 */
/**
 * A walkover changed to a default, or a default to a walkover, for the same winner, without a word on carrying it: an
 * exit that was carried on stays carried, under its new status.
 */
function changesCarriedExit({ matchUpId, matchUpStatus, winningSide, flags }: OutcomeRequest, view: OutcomeView) {
  const { existing } = view;
  if (flags.propagateExitStatus !== undefined || !winningSide || winningSide !== existing.winningSide) return false;
  if (matchUpStatus !== WALKOVER && matchUpStatus !== DEFAULTED) return false;
  if (existing.matchUpStatus !== (matchUpStatus === WALKOVER ? DEFAULTED : WALKOVER)) return false;
  return !!view.inContextDrawMatchUps?.some((m) => exitCarriedFrom({ sourceMatchUpId: matchUpId, matchUp: m }));
}

// A player can reach an unopposed award through a BYE. A replacement
// takes that player and their award back together. Both calls must
// succeed on the projected draw before any part of either is written.
function replacePastBye(args: BuildViewArgs, view: OutcomeView): ReturnType<typeof planCall> | undefined {
  const { request } = args;
  if (
    view.isTeam ||
    view.line ||
    !request.winningSide ||
    !view.existing.winningSide ||
    request.winningSide === view.existing.winningSide ||
    !bareResultRequest(request)
  )
    return;
  const bye = indexed(view, view.targets.loserMatchUpId);
  const award = indexed(view, view.correctionKindBlockedBy);
  const loser = view.targets.sideParticipantIds[view.existing.winningSide === 1 ? 2 : 1];
  if (
    !award ||
    !loser ||
    bye?.matchUpStatus !== BYE ||
    bye.winnerMatchUpId !== award.matchUpId ||
    !unopposedAward(view, award) ||
    !award.sides?.some((s) => s.participantId === loser)
  )
    return;
  const step = planStep(args, view);
  const cleared = step?.([], {
    matchUpId: award.matchUpId,
    matchUpStatus: TO_BE_PLAYED,
    score: { sets: [] },
    flags: { propagateRetirementAsExit: request.flags.propagateRetirementAsExit },
  });
  if (!cleared?.ops?.length) return;
  const replacement = step?.(cleared.ops, request);
  if (!replacement?.ops) return;
  return {
    outcome: { ops: [...cleared.ops, ...replacement.ops], shape: replacement.shape },
    phases: undefined,
    refusedOnCopy: undefined,
    route: chooseRoute(request, { ...view, activeDownstream: false }),
  };
}

export function decideOutcomeV2(args: BuildViewArgs): {
  refused?: ResultType;
  owned?: ResultType;
  /** `owned` is v1's whole answer for a call recorded on a copy (`plan/recordedCall.ts`) */
  recorded?: boolean;
  /** v1's refusal of the call, met on a copy before any write (`plan/recordedCall.ts`), returned as it stands */
  refusedOnCopy?: ResultType;
} {
  // A carried exit arrives as part of another result. Rebuilding a submitted
  // relabel, on the other hand, must keep the original position requirement.
  const submission = { submitted: !args.request.flags.propagatingExit };
  let view = buildOutcomeView(args, submission);
  const submitted = args.request;
  // Resolve an invalid schedule on the submitted call, in refusal order.
  // Rebuilding the view or replacing a result must never set that failure aside.
  const blockedSchedule = view.scheduleRefusal && refuseOutcome(submitted, view);
  if (blockedSchedule) return { refused: toResult(blockedSchedule, args) };
  const fields = separateResultFields(args, view);
  if (fields) args = { ...args, request: fields.request };
  if (view.releasedExit) {
    const blocked = refuseSubmittedResult(args.request, view);
    if (blocked) return { refused: toResult(blocked, args) };
    const { releasedExit } = view;
    args = { ...args, request: { ...args.request, ...releasedExit.result } };
    view = { ...buildOutcomeView(args), releasedExit };
  }
  if (changesCarriedExit(args.request, view)) {
    const flags = { ...args.request.flags, propagateExitStatus: true };
    args = { ...args, request: { ...args.request, flags } };
    view = buildOutcomeView(args, submission);
  }
  const refusal: Refusal | undefined = refuseOutcome(args.request, view) ?? refuseTeamWinner(submitted, args, view);
  let replacement: ReturnType<typeof planCall> | undefined;
  if (refusal?.row === 22) replacement = replacePastBye(args, view);
  else if (!refusal) replacement = clearWhereByeWon(args, view);
  if (refusal && !replacement) return { refused: toResult(refusal, args) };
  if (fields?.failure) return { refused: fields.failure };
  const bye = refuseSubmittedBye(submitted);
  // Keep a refusal the plan already gives. A submitted BYE cannot
  // reach the recorder, even when the plan declines the call.
  const decision = replacement ?? planCall(bye ? { ...args, writeOnCopy: undefined } : args, view);
  if (decision.refused) return { refused: decision.refused };
  if (bye) return { refused: toResult(bye, args) };
  const { outcome, phases, route, refusedOnCopy } = decision;
  // A REFUSAL CHANGES NOTHING: v1 on the copy refused the call, as v1 on the stored record would, after its writes
  if (refusedOnCopy) return { refusedOnCopy };
  if (!outcome.ops || !OWNED_SHAPES.has(outcome.shape)) return {};
  const { shape } = outcome;
  let ops = outcome.ops;
  if (fields && !outcome.recordedResult) {
    const forwarded =
      route === DOUBLE_EXIT_ROUTE && submitted.carries?.notes
        ? notedDoubleExit({ view, request: submitted, settles: carrySettles(args, view) }, ops, !!fields.notes)
        : undefined;
    ops = forwarded ?? withResultFields(fields, ops);
  }
  const native = !outcome.recordedResult && ops.length > 0;
  const write = () => {
    const applied = applyOwnedPlan({ args, ops, shape, route });
    if (native && !applied.error && view.draw.perMatchUpCompetition) refreshCompetition(args);
    return applied;
  };
  const timed = phases && ops !== outcome.ops ? compileTemporalPhases({ args, view, route, ops }) : phases;
  const applied: ResultType = timed ? applyTemporalPhases(args, timed, shape) : applyWithClock(write, native);
  // a call recorded whole returns what v1 returned for it
  if (applied.error || !outcome.recordedResult) return { owned: applied };
  return { owned: outcome.recordedResult, recorded: true };
}

function applyWithClock(write: () => ResultType, native: boolean) {
  if (!native || getCapturedClock() !== undefined) return write();
  // Preserve a direct caller's throwing clock contract. Capture before the first write.
  const run = withCapturedClock(() => ({ result: write() }));
  if ('error' in run) throw new Error(run.message);
  return run.result;
}

/** Recompute ratings once from the completed draw. A recorded program already contains this write. */
function refreshCompetition({ matchUpsMap, request, tournamentRecord, drawDefinition, event }: BuildViewArgs) {
  const matchUp = matchUpsMap?.drawMatchUps.find((m) => m.matchUpId === request.matchUpId);
  if (matchUp?.winningSide && drawDefinition)
    processCompetitionMatchUp({ tournamentRecord, drawDefinition, matchUp, event });
}

/** Automatic scoring is switched on the dual itself. A line's call does neither, whatever it does to its dual. */
const lineFlags = ({ flags }: OutcomeRequest): OutcomeRequest['flags'] => ({
  ...flags,
  disableAutoCalc: undefined,
  enableAutoCalc: false,
});

const ONLY_SCORE = 'only-score';

/** A line can decide its dual, or withdraw a direction its earlier tally earned. */
function dualCallFor(route: Route | undefined, args: BuildViewArgs, view: OutcomeView): DualCall | undefined {
  const line = view.line;
  // With automatic scoring off, no line decides or reopens its dual.
  if (line?.autoCalcDisabled || recordsLineAlone(view)) return undefined;
  const replacing = line?.projectedWinningSide && line.dualWinningSide;
  // The last line can end level and still complete a dual that its total decides.
  // So can a line that both sides leave, where the match was opened again with its other lines played.
  const undecided = route === REMOVE_DIRECTED || route === APPLY_VALUES || route === ONLY_SCORE;
  const levels = !!line?.projectedWinningSide && !replacing && undecided;
  if (levels) return decidedDualCall(args, view);
  if (route === 'winner' || (replacing && (route === REMOVE_DIRECTED || route === CLEAR_SCORE)))
    return decidedDualCall(args, view);
  // A line removed, left unfinished or given a double exit can take back the decision the lines had made.
  const takesBack = route === REMOVE_DIRECTED || route === ONLY_SCORE || route === APPLY_VALUES;
  if (route === 'line-score' || (takesBack && line?.dualLineDecided)) return undecidedDualCall(args, view);
  return undefined;
}

/**
 * a line whose result leaves its decided dual's lines projecting no winner un-decides the dual: v1
 * (`scoreModification`, `removeDirectedParticipants` through the line) takes the dual's winner back out of the next
 * dual and writes its tally. v2 plans that as the dual's own removal, from a view of the dual whose request is its
 * projected tally with no winner (routed `remove-directed`, vetted as any removal).
 */
function undecidedDualCall(args: BuildViewArgs, view: OutcomeView): DualCall | undefined {
  const line = view.line;
  if (!line || line.autoCalcDisabled || !line.dualWinningSide || line.projectedWinningSide) return undefined;
  const request: OutcomeRequest = {
    flags: lineFlags(args.request),
    matchUpId: line.dualMatchUpId,
    // Withdraw the direction with the surviving tally. Clearing the last result also removes its inherited format.
    ...(line.dualRewrite.clearsInitialScore && !args.request.winningSide
      ? { matchUpStatus: TO_BE_PLAYED }
      : { score: line.projectedScore }),
  };
  const dualView = buildOutcomeView({
    ...args,
    clearingDirection: args.request.matchUpStatus === TO_BE_PLAYED,
    request,
    inContextDrawMatchUps: view.inContextDrawMatchUps,
    structural: view.structural,
  });
  const route = chooseRoute(request, dualView);
  return {
    write: route ? planWrite(request, dualView, route) : undefined,
    direction: route ? planDirection(request, dualView, route) : undefined,
    rebuild: rebuildView(args, dualView, request),
    asPlayers: plannedAsPlayers(args, request, dualView),
    view: dualView,
    request,
    route,
  };
}

/**
 * A team match that a later result holds cannot be opened again. Nor can its winner be changed or taken away, by a call
 * on the match or on one of its lines: that would put a team out of the later match, or another in its place.
 */
function heldTeamMatchRefusal(args: BuildViewArgs, view: OutcomeView): ResultType | undefined {
  const { line, existing, isTeam } = view;
  if ((!isTeam && !line) || line?.autoCalcDisabled) return undefined;
  // the caller asks for the change to go through beneath later results
  if (args.request.flags.allowChangePropagation) return undefined;
  const winner = line ? line.dualWinningSide : existing.winningSide;
  const decided = winner || isDoubleExit(line ? line.dualMatchUpStatus : existing.matchUpStatus);
  if (!decided || (winner && winner === (line ? line.projectedWinningSide : args.request.winningSide)))
    return undefined;
  const request: OutcomeRequest = {
    matchUpId: line ? line.dualMatchUpId : args.request.matchUpId,
    matchUpStatus: TO_BE_PLAYED,
    score: { sets: [] },
    flags: { propagateRetirementAsExit: args.request.flags.propagateRetirementAsExit },
  };
  const opened = buildOutcomeView({
    ...args,
    request,
    inContextDrawMatchUps: view.inContextDrawMatchUps,
    structural: view.structural,
  });
  const refusal = refuseOutcome(request, opened);
  return refusal?.error === RESULTS_DOWNSTREAM ? toResult(refusal, args) : undefined;
}

// A line needs participants even when its result cannot change the team decision.
function lineRefusal(request: OutcomeRequest, view: OutcomeView, route?: Route): Refusal | undefined {
  if (!view.line) return;
  // A manual winner and a withdrawal both check the line's own assignments.
  // Without assigned positions, enabling on an unplayed award still
  // goes through its status check first.
  const manualScore =
    request.flags.disableAutoCalc !== false &&
    (route === 'winner' || (route === REMOVE_DIRECTED && !isExit(view.line.dualMatchUpStatus)));
  const enableWithPositions = request.flags.enableAutoCalc && view.participants.required;
  const playedWinner =
    route === 'winner' && request.winningSide && (!request.matchUpStatus || request.matchUpStatus === COMPLETED);
  // Points on a hand-scored line still require assignments. A tally
  // alone does not turn off automatic scoring on the stored dual.
  const byeWithPoints =
    request.matchUpStatus === BYE &&
    !request.flags.propagatingExit &&
    request.flags.disableAutoCalc !== false &&
    checkScoreHasValue({ score: request.score });
  const dual = byeWithPoints ? indexed(view, view.line.dualMatchUpId) : undefined;
  const manualBye = dual?.disableAutoCalc ?? dual?._disableAutoCalc;
  // With a team still to come, the status or the vacant winner's seat
  // can give a more specific refusal before the players are checked.
  const missingPlayers =
    view.line.autoCalcDisabled &&
    view.line.teamsSeated &&
    !view.participants.count &&
    view.participants.requireForScoring &&
    (playedWinner || (manualScore && (enableWithPositions || !lineValidToScore(view, request))));
  if (missingPlayers || (manualBye && !lineValidToScore(view, request))) {
    return refuse(33, MISSING_ASSIGNMENTS, {
      extra: { stack: ['attemptToModifyScore', 'noDownStreamDependencies', 'setMatchUpStatus'] },
    });
  }
  // A manual score still checks the participants when removing a line. Keep the original refusal before any write.
  const needsPlayers = view.line.autoCalcDisabled
    ? route === REMOVE_DIRECTED && isExit(view.line.dualMatchUpStatus)
    : route === 'winner';
  return needsPlayers && !lineValidToScore(view, request) ? refuse(33, MISSING_ASSIGNMENTS) : undefined;
}

/** A walkover is not carried over a result entered for the team it was given against. */
function refusedCarry(args: BuildViewArgs, request: OutcomeRequest, view: OutcomeView): ResultType | undefined {
  // Withdrawing a carried loss also withdraws its opponent's award.
  // A line played further on holds that award in place.
  const withdraws =
    view.isTeam &&
    request.winningSide === view.existing.winningSide &&
    request.flags.propagateExitStatus === false &&
    view.targets.loserMatchUpCarriesSourceExit;
  const blocker = withdraws
    ? enteredFrom(view, indexed(view, view.targets.loserMatchUpId))
    : enteredWhereCarried(request, view);
  return blocker
    ? toResult(blockedCorrection(request, { ...view, correctionKindBlockedBy: blocker }), args)
    : undefined;
}

function closedTeamFeed(
  args: BuildViewArgs,
  { request, view, direction }: Pick<DualCall, 'request' | 'view' | 'direction'>,
): ResultType | undefined {
  if (!view.isTeam || args.force) return undefined;
  const refusal = refuseClosedTeamFeed(request, view);
  if (refusal) return toResult(refusal, args);
  // The original result came from lines. If both places are closed,
  // check the corrected team result against the same seats as players.
  const seat = view.targets.loserTargetSeat;
  if (view.existing.winningSide && seat?.bye && seat.opponentBye && args.drawDefinition) {
    const players = playerArgs(args, request, args.drawDefinition);
    return buildOutcomeView(players).heldSeat;
  }
  return closedFeederRefusal(args, view, direction);
}

/** A line that decides its match is refused, as the match's own result is, where a place its teams go to is taken. */
function refusedDual(dual?: DualCall): ResultType | undefined {
  const taken = dual?.request.winningSide ? dual.view.heldSeat : undefined;
  return taken && { error: taken.error, context: taken.context };
}

/**
 * a line whose projection decides its dual makes the dual's own call, which v2 plans as it plans any call: from a
 * view of the dual taken on the line's own index (no hydration), the dual's request is its projected winner, COMPLETED,
 * with its projected score. Routed, written and directed by the same functions a singles result is.
 */
function decidedDualCall(args: BuildViewArgs, view: OutcomeView): DualCall | undefined {
  const line = view.line;
  const winningSide = line?.projectedWinningSide;
  if (
    !line ||
    line.autoCalcDisabled ||
    line.dualWinningSide === winningSide ||
    (winningSide !== 1 && winningSide !== 2)
  )
    return undefined;
  const request: OutcomeRequest = {
    flags: lineFlags(args.request),
    matchUpId: line.dualMatchUpId,
    matchUpStatus: COMPLETED,
    score: line.projectedScore,
    winningSide,
  };
  const dualView = buildOutcomeView({
    ...args,
    request,
    inContextDrawMatchUps: view.inContextDrawMatchUps,
    structural: view.structural,
  });
  const route = chooseRoute(request, dualView);
  return {
    write: route ? planWrite(request, dualView, route) : undefined,
    direction: route ? planDirection(request, dualView, route) : undefined,
    // Following a reversal this rebuild must read the dual, not the edited line.
    rebuild: rebuildView({ ...args, request }, dualView, request),
    asPlayers: plannedAsPlayers(args, request, dualView),
    view: dualView,
    request,
    route,
  };
}

function autoCalculated(request: OutcomeRequest, view: OutcomeView): OutcomeRequest {
  if (!view.isTeam || !request.flags.enableAutoCalc || !view.dualProjection) return request;
  if (view.dualProjection.onClear) return { ...request, ...view.dualProjection.onClear.result };
  return { ...request, winningSide: view.dualProjection.projectedWinningSide, score: view.dualProjection.score };
}

function toResult(refusal: Refusal, args: BuildViewArgs): ResultType {
  const matchUp = refusal.namesMatchUp
    ? args.matchUpsMap?.drawMatchUps.find((candidate) => candidate.matchUpId === args.request.matchUpId)
    : undefined;
  const context =
    refusal.context || matchUp ? { ...(refusal.context ?? {}), ...(matchUp ? { matchUp } : {}) } : undefined;
  return {
    error: refusal.error,
    ...(refusal.info ? { info: refusal.info } : {}),
    ...(context ? { context } : {}),
    ...(refusal.extra ?? {}),
  };
}

/** Fold the complete program, append final cleanup, and return the authoritative executable plan and view. */
/** the settle has-work predicates on a working view the call's ops leave, as `finalizePlan` reads them */
/** A line that sends nobody on: what else the draw may owe was owed before, and is not this call's to settle. */
function writesLineAlone({ line, group }: OutcomeView, { matchUpId }: OutcomeRequest, ops: OutcomeOp[]) {
  const own = new Set([matchUpId, line?.dualMatchUpId]);
  // Refreshing the group's standings for a held or manual team score
  // moves no team. It must not reopen the double exit above the line.
  return (
    !!line &&
    ops.every(
      (op) =>
        'entity' in op ||
        ('matchUpId' in op && own.has(op.matchUpId)) ||
        (op.op === 'setParticipantResults' &&
          op.structureId === group?.structureId &&
          (line.teamDecisionStands || line.autoCalcDisabled)),
    )
  );
}

function settleSites(args: BuildViewArgs, view: OutcomeView, working: WorkingView, ops: OutcomeOp[]): SettleSite[] {
  return writesLineAlone(view, args.request, ops) ? [] : owedSites(args, view, working, ops);
}

/** What the draw owes on the view the call's ops leave, whoever left it owed. */
function owedSites(args: BuildViewArgs, view: OutcomeView, working: WorkingView, ops: OutcomeOp[]): SettleSite[] {
  if (!args.drawDefinition || !view.inContextDrawMatchUps) return [];
  // AS WRITTEN: a whole-call recording is v1's own write, its settle passes run. What they left owed is what v1 leaves
  // owed on the stored record, for the next call's settle; the predicates have nothing to add to it
  if (ops.some((op) => op.op === 'announceRecorded' && op.asWritten)) return [];
  return predictSettleWork({
    propagateRetirementAsExit: args.request.flags.propagateRetirementAsExit,
    propagateExitStatus: args.request.flags.propagateExitStatus,
    // In a pre-feed round neither route sends a participant until advancement is chosen.
    loserLinked: !!view.targets.loserLink && (view.isTeam || !!view.line || !view.targets.luckyPreFeed),
    loserSeatStandsAsBye:
      !!view.targets.loserTargetSeat?.bye && (!view.isTeam || !!view.targets.loserTargetSeat.byeFromPropagation),
    // doubleExitAdvancement stops in a lucky-based draw or a group. A line's targets belong
    // to its dual, and a final without a winner target has nowhere to produce an exit.
    contained:
      !!view.draw.luckyBased || (!!view.group && !view.group.adHoc) || !!view.line || !view.targets.winnerMatchUpId,
    inContextDrawMatchUps: view.inContextDrawMatchUps,
    dualMatchUpId: view.line?.dualMatchUpId,
    matchUpId: args.request.matchUpId,
    tournamentRecord: args.tournamentRecord,
    drawDefinition: args.drawDefinition,
    event: args.event,
    working,
    ops,
  });
}

/**
 * C27 owns a call whole or not at all (`planOutcome`), and a call whose planned ops leave settle work is asked for whole
 * (`recordedWhole`): whether a plan's ops leave a settle pass work, read before the plan is returned, on the working view
 * they leave. Stale scored times belong to `finalizePlan` cleanup. A
 * program that cannot be folded here is not known to settle clean.
 */
function carrySettles(args: BuildViewArgs, view: OutcomeView) {
  return (ops: OutcomeOp[]) => {
    const fold = settleFolds.get(ops) ?? settleFold(args, view, ops);
    if (!fold || fold.error !== undefined) return true;
    return fold.sites.some((site) => site !== 'reconcileScoredTimes');
  };
}

/**
 * ONE FOLD PER PLAN: the working view `carrySettles` folded a plan's ops into and the settle sites it read there, or the
 * error the fold met, kept by the ops array itself until the call's `finalizePlan` takes them. `planOutcome` asks
 * `settles` of every plan it returns ops for, and the plan it returns is that same array, so asking costs a planned
 * call no second fold.
 */
type SettleFold =
  | { working: WorkingView; sites: SettleSite[]; settled: OutcomeOp[]; plan?: OutcomeOp[]; error?: undefined }
  | { error: string };
const settleFolds = new WeakMap<OutcomeOp[], SettleFold>();

/** `finalizePlan`'s fold of a program, made where `projectOutcome` would make one: undefined where it would not */
function settleFold(args: BuildViewArgs, view: OutcomeView, ops: OutcomeOp[]): SettleFold | undefined {
  const { drawDefinition, matchUpsMap } = args;
  const { inContextDrawMatchUps } = view;
  if (!drawDefinition || !matchUpsMap || !inContextDrawMatchUps) return undefined;
  const fresh = () =>
    createWorkingView({
      clockFree: args.clockFree,
      inContextDrawMatchUps,
      structural: view.structural,
      tournamentRecord: args.tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event: args.event,
    });
  const working = fresh();
  const { error } = working.apply(ops);
  const alone = writesLineAlone(view, args.request, ops);
  const first: SettleFold = error ? { error } : foldSettled(args, view, working, ops, fresh, alone);
  const fold = first.error === undefined ? (withLeftovers(args, view, ops, first, fresh, alone) ?? first) : first;
  settleFolds.set(ops, fold);
  return fold;
}

const LEFTOVERS = new Set<SettleSite>(['reconcileDepartedTeamLines', 'reconcileByeResults', 'reconcileByeDualLines']);

/** What the call leaves behind in a match it empties, or an older record holds there, goes in the same plan. */
function withLeftovers(
  args: BuildViewArgs,
  view: OutcomeView,
  ops: OutcomeOp[],
  { sites }: { sites: SettleSite[] },
  fresh: () => WorkingView,
  alone: boolean,
): SettleFold | undefined {
  const crowded = view.inContextDrawMatchUps?.some((matchUp) => (matchUp.drawPositions?.length ?? 0) > 2);
  // A changed winner can replace a team without leaving an empty seat.
  const calledOff = view.isTeam || view.line ? view.inContextDrawMatchUps?.filter(onlyUnassignedCallOffs) : undefined;
  // a line written alone reports no sites, and what another match still holds is cleaned with it all the same
  if (!args.drawDefinition || (!crowded && !alone && !calledOff?.length && !sites.some((site) => LEFTOVERS.has(site))))
    return;
  const working = fresh();
  if (working.apply(ops).error) return;
  const left = [
    ...(crowded ? provenPlaceOps(ops, working) : []),
    ...emptiedLineOps(args.drawDefinition, working, calledOff, args.event),
  ];
  if (!left.length || working.apply(left).error) return;
  const fold = foldSettled(args, view, working, [...ops, ...left], fresh, alone);
  // a rewritten program holds them already
  return fold.error === undefined && !fold.plan ? { ...fold, settled: [...left, ...fold.settled] } : fold;
}

/** A line written alone settles what the draw owes where that is one clean placement, and is not held up by the rest. */
function foldSettled(
  args: BuildViewArgs,
  view: OutcomeView,
  working: WorkingView,
  ops: OutcomeOp[],
  fresh: () => WorkingView,
  alone: boolean,
): SettleFold {
  const fold = settledFold(args, view, working, ops, fresh);
  if (!alone || fold.error !== undefined || !fold.sites.some((site) => site !== 'reconcileScoredTimes')) return fold;
  // the attempt may have written on its view
  const own = fresh();
  const { error } = own.apply(ops);
  return error ? { error } : { working: own, sites: [], settled: [] };
}

// Two losing sides can be owed the same last place beside a hand
// bye. Once the first leaves, the other advances through that bye.
function refillBesideBye(working: WorkingView, view: OutcomeView, ops: OutcomeOp[]): OutcomeOp[] | undefined {
  if (!view.targets.loserTargetSeat?.opponentBye) return;
  const { drawDefinition, inContextDrawMatchUps, matchUpsMap } = working;
  const owed = findOwed({ drawDefinition, inContextDrawMatchUps, matchUpsMap, done: new Set() });
  const source = inContextDrawMatchUps.find((m) => m.matchUpId === owed?.matchUpId);
  if (!source?.winningSide || !source.loserMatchUpId || source.loserMatchUpId !== view.targets.loserMatchUpId) return;
  const match = inContextDrawMatchUps.find((m) => m.matchUpId === source.loserMatchUpId);
  const participantId = source.sides?.find((s) => s.sideNumber === 3 - source.winningSide!)?.participantId;
  if (!participantId || !match?.structureId || match.matchUpStatus !== BYE) return;
  const structureId = match.structureId;
  const drawPosition = match.sides?.find((s) => !s.bye && !s.participantId)?.drawPosition;
  if (
    !drawPosition ||
    !ops.some((op) => op.op === 'clearPosition' && op.structureId === structureId && op.drawPosition === drawPosition)
  )
    return;
  return [{ op: 'assignPosition', structureId, drawPosition, participantId }];
}

/**
 * Settle one outstanding placement on the projected draw. A consolation
 * reservation can cancel a write. An advance past a BYE only appends
 * placements. Both must leave the whole draw settled on a second read.
 */
function settledFold(
  args: BuildViewArgs,
  view: OutcomeView,
  working: WorkingView,
  ops: OutcomeOp[],
  fresh: () => WorkingView,
): SettleFold {
  const sites = owedSites(args, view, working, ops);
  const unsettled: SettleFold = { working, sites, settled: [] };
  const owed = sites.filter((site) => site !== 'reconcileScoredTimes');
  if (owed.length !== 1) return unsettled;
  const advance = owed[0] === 'reconcileByeAdvancements';
  const { matchUpStatus, winningSide } = args.request;
  const reservation =
    owed[0] === 'settleForwardConsequences' &&
    (!!winningSide || matchUpStatus === TO_BE_PLAYED || isDoubleExit(matchUpStatus) || !!view.existing.winningSide);
  const held =
    (!!view.line ||
      view.targets.winnerLink ||
      (!view.isTeam &&
        isDoubleExit(matchUpStatus) &&
        working.inContextDrawMatchUps.some((m) => !!m.winnerMatchUpId && m.winnerMatchUpId === m.loserMatchUpId))) &&
    owed[0] === 'settleHeldExits';
  if (!advance && !reservation && !held && owed[0] !== 'reconcileConsolationReservations') return unsettled;
  const clean = (found: SettleSite[]) => !found.some((site) => site !== 'reconcileScoredTimes');
  const plan = owed[0] === 'reconcileConsolationReservations' ? withoutOwnSeatWrite(working, ops, view) : undefined;
  if (plan) {
    const rewritten = fresh();
    const winner = reservedTeamWinner(view, working, plan);
    if (rewritten.apply(plan).error) return unsettled;
    // A new arrival still advances through a reservation that stays.
    const through = advanceAfterBye(rewritten, view);
    if (through) {
      if (rewritten.apply(through).error) return unsettled;
      plan.push(...through);
    }
    const lineUps = settledLineUps(args, view, rewritten, plan, winner);
    if (rewritten.apply(lineUps).error) return unsettled;
    const after = owedSites(args, view, rewritten, [...plan, ...lineUps]);
    return clean(after) ? { working: rewritten, sites: after, settled: lineUps, plan } : unsettled;
  }
  const advancePosition = reservation ? reservePendingSeat : advanceAfterBye;
  let settled: OutcomeOp[] | undefined;
  if (advance || reservation)
    settled =
      advancePosition(working, view, ops, args.request.flags.propagateExitStatus) ??
      (reservation ? refillBesideBye(working, view, ops) : undefined);
  else if (held) settled = priorExitArrivals({ view, project: projectOutcome(args, view) }, ops);
  else settled = reservationSettleOps(working, ops, view);
  if (!settled || working.apply(settled).error) return unsettled;
  if (owed[0] === 'reconcileConsolationReservations' && !advanceReservation(working, view, settled)) return unsettled;
  const lineUps = settledLineUps(args, view, working, [...ops, ...settled]);
  if (working.apply(lineUps).error) return unsettled;
  const placed = [...settled, ...lineUps];
  const after = owedSites(args, view, working, [...ops, ...placed]);
  return clean(after) ? { working, sites: after, settled: placed } : unsettled;
}

function advanceReservation(working: WorkingView, view: OutcomeView, settled: OutcomeOp[]) {
  if (view.isTeam) return true;
  const through = advanceAfterBye(working, view);
  if (!through) return true;
  if (working.apply(through).error) return false;
  settled.push(...through);
  return true;
}

// A carried award may put the other team through a reserved BYE. Number
// the two sides of the award and carry its winner's line-up on both hops.
function reservedTeamWinner(view: OutcomeView, working: WorkingView, plan: OutcomeOp[]) {
  if (!view.isTeam) return;
  const entry = working.inContextDrawMatchUps.find((m) => m.matchUpId === view.targets.loserMatchUpId);
  if (!entry?.winningSide || indexed(view, entry.winnerMatchUpId)?.matchUpStatus !== BYE) return;
  const index = plan.findIndex((op) => op.op === 'setMatchUpResult' && op.matchUpId === entry.matchUpId);
  const award = plan[index];
  if (award?.op !== 'setMatchUpResult') return;
  plan[index] = { ...award, ensuredSides: carriedByeDualSides(working.drawDefinition, entry) };
  return entry.sides?.find((s) => s.sideNumber === entry.winningSide)?.participantId;
}

/** A team settled into a dual takes its line-up there, and one that is still in its dual keeps the one it had. */
function settledLineUps(
  { drawDefinition }: BuildViewArgs,
  view: OutcomeView,
  working: WorkingView,
  ops: OutcomeOp[],
  winner?: string,
): OutcomeOp[] {
  if (!drawDefinition || (!view.isTeam && !view.line)) return [];
  const arrived = arrivedLineUpOps({ project: () => working, view }, working.drawDefinition, ops, winner) ?? [];
  const missing = arrived.filter(
    (op) =>
      op.op === 'setSideLineUp' &&
      'sideNumber' in op &&
      !storedSide(working.drawDefinition, op.matchUpId, op.sideNumber)?.lineUp?.length,
  );
  return [...missing, ...keptLineUpOps(view, drawDefinition, working)];
}

/**
 * An older correction can have left a match three places. When a feeder of it is written, or loses a player, only the
 * places the bracket proves stay: those of its feeders' winners, and of a BYE's opponent.
 */
function provenPlaceOps(ops: OutcomeOp[], { inContextDrawMatchUps: matchUps }: WorkingView): OutcomeOp[] {
  const written = new Set(ops.flatMap((op) => ('matchUpId' in op && op.matchUpId ? [op.matchUpId] : [])));
  const cleared = new Set(ops.flatMap((op) => (op.op === 'clearPosition' ? [op.structureId] : [])));
  return matchUps.flatMap(({ matchUpId, structureId, drawPositions }): OutcomeOp[] => {
    const places = drawPositions?.filter(Boolean) ?? [];
    if (places.length < 3 || !structureId) return [];
    const feeders = matchUps.filter((m) => m.winnerMatchUpId === matchUpId && m.structureId === structureId);
    if (!cleared.has(structureId) && !feeders.some((feeder) => written.has(feeder.matchUpId))) return [];
    const unproven = feeders.flatMap(({ sides, winningSide, matchUpStatus }) =>
      (sides ?? []).flatMap(({ drawPosition, sideNumber, bye }) =>
        sideNumber === winningSide || (matchUpStatus === BYE && !bye) ? [] : (drawPosition ?? []),
      ),
    );
    const proven = places.filter((position) => !unproven.includes(position));
    if (proven.length === places.length) return [];
    return [
      { op: 'setMatchUpDrawPositions', matchUpId, drawPositions: proven },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    ];
  });
}

function finalizePlan({
  args,
  view,
  ops,
}: {
  args: BuildViewArgs;
  view: OutcomeView;
  ops?: OutcomeOp[];
}):
  { ops: OutcomeOp[]; sites: SettleSite[] } | { error: string } | { stranded: string } | { held: string } | undefined {
  if (!ops || !args.drawDefinition || !args.matchUpsMap || !view.inContextDrawMatchUps) return undefined;
  // the fold `settles` made of these very ops, if it asked: taken once, the cleanup below is folded into it
  const shared = settleFolds.get(ops);
  settleFolds.delete(ops);
  if (shared?.error !== undefined) return { error: shared.error };
  const working =
    shared?.working ??
    createWorkingView({
      clockFree: args.clockFree,
      inContextDrawMatchUps: view.inContextDrawMatchUps,
      structural: view.structural,
      tournamentRecord: args.tournamentRecord,
      drawDefinition: args.drawDefinition,
      matchUpsMap: args.matchUpsMap,
      event: args.event,
    });
  const applied: { error?: string } = shared ? {} : working.apply(ops);
  if (applied.error) return { error: applied.error };
  const after = { matchUps: working.matchUpsMap.drawMatchUps, drawDefinition: working.drawDefinition };
  const own = [args.request.matchUpId, view.matchUpTieId];
  const stranded = !args.request.flags.propagatingExit && strandedPlayedLine(view, after, own, args.request);
  if (stranded) return { stranded };
  const held = !args.request.flags.propagatingExit && heldByEnteredResult(args.request, view, after.matchUps);
  if (held) return { held };
  const cleanup: OutcomeOp[] = reopenedTallyOps(
    view,
    [...(shared?.plan ?? ops), ...(shared?.settled ?? [])],
    after,
    own,
  );
  // a team match its lines decided follows its last line's time
  const staleTimes = working.matchUpsMap.drawMatchUps.filter(
    (matchUp) => hasStaleScoredTime(matchUp) || hasStaleDualScoredTime(matchUp),
  );
  for (const matchUp of staleTimes) {
    const structureId = topLevelStructureId(working.drawDefinition, matchUp.matchUpId);
    if (!structureId) return { error: `scored-time cleanup cannot locate ${matchUp.matchUpId}` };
    cleanup.push(
      { op: 'clearMatchUpScoredTime', matchUpId: matchUp.matchUpId },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUp.matchUpId },
      { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: working.drawDefinition.drawId },
    );
  }
  if (cleanup.length) {
    const cleared = working.apply(cleanup);
    if (cleared.error) return { error: cleared.error };
  }
  const settled = shared?.settled ?? [];
  const planned = shared?.plan ?? ops;
  const completedOps = cleanup.length || settled.length ? [...planned, ...settled, ...cleanup] : planned;
  // the settle has-work predicates, recorded for the census to set against v1's per-pass writes (nothing outside telemetry)
  // the sites `settles` read stand unless cleanup was appended, which the predicates are asked again after
  const sites = shared && !cleanup.length ? shared.sites : settleSites(args, view, working, completedOps);
  recordSettleEvent({ kind: 'predicted', site: PREDICTED_CALL });
  const predicted = new Set<SettleSite>(sites);
  if (cleanup.length) predicted.add('reconcileScoredTimes');
  for (const site of predicted) recordSettleEvent({ kind: 'predicted', site });
  return {
    ops: completedOps,
    sites,
  };
}
