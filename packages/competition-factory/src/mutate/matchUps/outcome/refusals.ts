import { unplayedLine } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { decidesLevelTeamMatch } from '@Query/matchUp/resultEligibility';
import { isDecidedOutsideScore } from '@Scoring/analysis/decidedResult';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { isDirectingMatchUpStatus, isNonDirectingMatchUpStatus } from '@Query/matchUp/checkStatusType';
import { getMatchUpStatusScopeViolation } from '@Query/matchUps/getMatchUpStatusScopeViolation';
import { lineTakesPlayedOnDualWinner } from '@Query/matchUp/lineTakesPlayedOnDualWinner';
import { rewritesCarriedExit } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import {
  enteredLoserExit,
  indexed,
  openWinnerTarget,
  positionsOf,
  propagatesSingleExit,
  storedLoserId,
} from './plan/planShared';
import { manualScoring } from '@Query/matchUp/lineClearBlocked';
import { lineDirectsUnfedDual } from '@Query/matchUp/lineDirectsUnfedDual';
import { lineWinnerSeatEmptyDetail } from '@Helpers/outcome/exitAwardable';
import { isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { isBracketWinnerSwap } from '@Query/matchUp/isBracketWinnerSwap';
import { unearnedLinkedSeats } from '@Query/matchUps/exitReceiptSides';
import { resultOppositeAByeDetail } from '@Query/matchUp/clearsABye';
import { awardAgainstLoser } from '@Query/drawDefinition/isActiveDownstream';
import { clearRefusal } from '@Query/drawDefinition/clearRefusal';
import { validateScore } from '@Scoring/analysis/validateScore';
import { heldBeyondDoubleExit } from './plan/heldByEnteredResult';
import { entersCarriedLoss } from './plan/pendingExit';
import { hasEarnedResult } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { planDirection } from './direction';
import { linkedAwardBlocker } from './plan/linkedRoundResults';
import { relabelledAward } from './plan/relabelDoubleExit';
import { withoutReasons } from './plan/submittedReasons';
import { planWrite } from './write';
import { awaitedSides } from './plan/awaitedOpponent';
import { isClearOutcome, noScoreSubmitted } from '@Query/matchUp/isClearOutcome';
import { definedAttributes } from '@Tools/definedAttributes';
import { chooseRoute, dualWinningSideChange } from './route';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { feederConflict } from './provenanceWrite';

// constants and types
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { BuildViewArgs, DirectionPlan, OutcomeRequest, OutcomeView, Refusal, Route } from './types';
import type { ErrorType } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  ANACHRONISM,
  CANNOT_CHANGE_FEED_ELIGIBILITY,
  CANNOT_CHANGE_OUTCOME,
  CANNOT_CHANGE_WINNING_SIDE,
  DRAW_POSITION_ACTIVE,
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_DATE,
  INVALID_MATCHUP_STATUS,
  INVALID_MATCHUP_STATUS_BYE,
  INVALID_TIME,
  INVALID_VALUES,
  INVALID_WINNING_SIDE,
  MATCHUP_NOT_FOUND,
  MATCHUP_STATUS_OUT_OF_SCOPE,
  MISSING_DRAW_DEFINITION,
  MISSING_ASSIGNMENTS,
  MISSING_DRAW_POSITIONS,
  MISSING_MATCHUP_ID,
  NO_VALID_ACTIONS,
  RESULTS_DOWNSTREAM,
  UNRECOGNIZED_MATCHUP_FORMAT,
} from '@Constants/errorConditionConstants';
import {
  ABANDONED,
  AWAITING_RESULT,
  BYE,
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  INCOMPLETE,
  participantsRequiredMatchUpStatuses,
  SUSPENDED,
  TO_BE_PLAYED,
  validMatchUpStatuses,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * The outcome pipeline, v2: the refusals (§ 2 of the spec), as one pure function.
 *
 * `refuseOutcome(request, view)` returns the first refusal or `undefined`. It writes nothing and
 * reads nothing but its two arguments, so a port can run it on the view alone. The ORDER is v1's
 * measured order, which the spec's table approximates: the TEAM clause of row 5 is asked after row
 * 10, and the participants clause of row 6 after row 11 (both corrected on the page with this
 * module). Rows 16 to 18 are raised by the writes and are not decided here.
 */

const LIVE = new Set<string>([IN_PROGRESS, SUSPENDED]);
const NON_RESULT = new Set<string>([CANCELLED, INCOMPLETE, ABANDONED, TO_BE_PLAYED]);
const EXITS = new Set<string>([WALKOVER, DEFAULTED, DOUBLE_WALKOVER, DOUBLE_DEFAULT]);

/**
 * A refusal's context holds the attributes that are defined, as v1's `decorateResult` leaves it (shallow: a context
 * carries references): a call naming no status is refused with no `matchUpStatus` key, not an undefined one
 */
export const refuse = (
  row: number,
  error: ErrorType,
  extra: Omit<Refusal, 'code' | 'error' | 'row'> = {},
): Refusal => ({
  code: error.code,
  error,
  row,
  ...extra,
  ...(extra.context ? { context: definedAttributes(extra.context, false, false, true) } : {}),
});

/** rows 1 to 4: the call itself */
function refuseCall(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  if (!request.matchUpId) return refuse(1, MISSING_MATCHUP_ID);
  if (!view.hasDrawDefinition) return refuse(2, MISSING_DRAW_DEFINITION);
  // a winningSide is 1 or 2, or absent; 0 is refused
  if (request.winningSide != null && ![1, 2].includes(request.winningSide)) return refuse(3, INVALID_WINNING_SIDE);
  if (!view.formatRecognized) return refuse(4, UNRECOGNIZED_MATCHUP_FORMAT);
  return undefined;
}

/** rows 5 to 8: the status named, and the matchUp found */
function refuseStatus(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { matchUpStatus, winningSide } = request;
  if (matchUpStatus && NON_RESULT.has(matchUpStatus) && winningSide)
    return refuse(5, INVALID_VALUES, { context: { matchUpStatus, winningSide } });
  if (matchUpStatus !== undefined && !validMatchUpStatuses.includes(matchUpStatus))
    return refuse(6, INVALID_MATCHUP_STATUS, { info: 'matchUpStatus does not exist' });
  // the tie scope needs the matchUp: before it is found both flags are undefined and nothing is refused on them
  const scope = getMatchUpStatusScopeViolation({
    isDeciderMatchUp: view.found ? !!view.isDeciderMatchUp : undefined,
    isTieMatchUp: view.found ? !!view.existing.collectionId : undefined,
    drawType: view.drawType,
    matchUpStatus,
  });
  if (scope) return refuse(7, MATCHUP_STATUS_OUT_OF_SCOPE, { info: scope });
  if (!view.found) return refuse(8, MATCHUP_NOT_FOUND);
  return undefined;
}

/** a played line of a team match further on holds both teams there: the call would take one of them out */
export function heldTeams(request: OutcomeRequest, view: OutcomeView, blockingMatchUpId: string): Refusal {
  const winningSide = view.line ? view.line.projectedWinningSide : request.winningSide;
  if (!winningSide || !view.existing.winningSide)
    return refuse(10, RESULTS_DOWNSTREAM, { context: { blockingMatchUpId } });
  return refuse(14, CANNOT_CHANGE_WINNING_SIDE, { context: { winningSide, blockingMatchUpId }, namesMatchUp: true });
}

/** The same entered result can block the source, the opposite feeder or
 * a deciding line of its dual. Preserve the order of the checks below. */
function blockedClear(view: OutcomeView): Refusal | undefined {
  const blockingMatchUpId = view.clearBlockedBy;
  return blockingMatchUpId ? refuse(10, RESULTS_DOWNSTREAM, { context: { blockingMatchUpId } }) : undefined;
}

/** row 9, the three conditions asked before the draw is consulted, then row 10 */
function refuseAgainstExisting(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { matchUpStatus, winningSide, score } = request;
  const { existing } = view;

  if ((existing.winningSide || winningSide) && matchUpStatus === BYE)
    return refuse(9, INCOMPATIBLE_MATCHUP_STATUS, {
      info: 'Cannot have Bye with winningSide',
      context: { matchUpStatus },
    });

  const live = !!matchUpStatus && LIVE.has(matchUpStatus);
  const carriesResult = !!winningSide || checkScoreHasValue({ score });
  if (live && !carriesResult && existing.validWinningScore)
    return refuse(9, INCOMPATIBLE_MATCHUP_STATUS, {
      info: 'Cannot revert a COMPLETED matchUp with a validated winning score to a live status; submit a corrected outcome or clear the result first',
      context: { matchUpStatus, currentMatchUpStatus: existing.matchUpStatus },
    });

  if (live && carriesResult && !view.isTeam) {
    if (winningSide)
      return refuse(9, INCOMPATIBLE_MATCHUP_STATUS, {
        info: 'A winningSide implies completion and cannot be set with a live matchUpStatus (IN_PROGRESS / SUSPENDED)',
        context: { matchUpStatus, winningSide },
      });
    if (view.impliedWinningSide)
      return refuse(9, INCOMPATIBLE_MATCHUP_STATUS, {
        info: 'Score implies a completed outcome and cannot be set with a live matchUpStatus (IN_PROGRESS / SUSPENDED)',
        context: { matchUpStatus, calculatedWinningSide: view.impliedWinningSide },
      });
  }

  // row 20, checked here: a carried or produced exit is changed at its ORIGIN, which is where another arriving exit comes from
  const rewrite = rewritesCarriedExit({
    existingWinningSide: existing.winningSide,
    existingStatus: existing.matchUpStatus,
    // Clearing a called-off match releases the pause. Its pending receipts
    // still belong to their feeders and decide the reopened match.
    carriedExit:
      existing.carriedExit &&
      !(
        (existing.matchUpStatus === ABANDONED || existing.matchUpStatus === CANCELLED) &&
        isClearOutcome(request, view.matchUpTieId)
      ),
    matchUpStatus,
    winningSide,
    score,
  });
  if (rewrite && !request.flags.propagatingExit && !entersCarriedLoss(request, view))
    return refuse(20, CANNOT_CHANGE_OUTCOME, {
      info: 'a carried exit is changed at its origin',
      context: { matchUpStatus: existing.matchUpStatus },
    });

  // row 21, checked here: a malformed round link, the matchUp's own or downstream
  const unreadable = view.unreadableLink;
  if (unreadable) return refuse(21, unreadable.error, { info: unreadable.info, context: unreadable.context });

  return refuseClear(request, view);
}

// A clear on a line only withdraws its team's loser if the tally
// loses its winner. The dual's links and receipts are already in view.
function heldByLoserAward(request: OutcomeRequest, view: OutcomeView) {
  const { line } = view;
  if (!line?.dualLineDecided || line.projectedWinningSide) return;
  // A submitted empty score clears the deciding line even without a
  // status. Omitting the score as well can leave a line in progress.
  const { matchUpStatus, winningSide, score, flags } = request;
  const emptyScore =
    matchUpStatus === undefined &&
    !winningSide &&
    score &&
    (score.sets?.length === 0 || !Object.keys(score).length) &&
    noScoreSubmitted(score) &&
    !flags.disableAutoCalc &&
    !flags.resetScorecard;
  if (!emptyScore && !isClearOutcome(request)) return;
  const dual = indexed(view, line.dualMatchUpId);
  const receiver = indexed(view, view.targets.loserMatchUpId);
  if (!dual || !receiver || !awardAgainstLoser(dual, receiver)) return;
  const pending = isExit(receiver.matchUpStatus);
  return clearRefusal({
    matchUp: dual,
    activeDownstream: pending,
    blockingMatchUpId: view.clearBlockedBy ?? (pending ? receiver.matchUpId : undefined),
    propagatedExit: view.propagatedExitStands,
  });
}

/** `matchUpActions` asks the same function whether to offer the clear. A dual that hands its scoring back to its lines
 * is a change of winner (`resultBlockingClear`), refused as one below. */
// An unnamed loser never occupied the free seat. The opposite feeder's
// pending exit stays put when this result is withdrawn.
function pendingOtherLoss(view: OutcomeView, sourceId?: string) {
  const seat = view.targets.loserTargetSeat;
  if (
    !sourceId ||
    view.activeDownstream ||
    view.participants.requireForScoring ||
    !view.existing.winningSide ||
    storedLoserId(view) ||
    !seat?.free ||
    !seat.opponentHeld
  )
    return false;
  const target = indexed(view, view.targets.loserMatchUpId);
  if (!target || target.winningSide || !isExit(target.matchUpStatus)) return false;
  const receipts = Object.values(target.sideExitProvenance ?? {});
  if (receipts.length !== 1 || receipts[0].matchUpStatus !== target.matchUpStatus) return false;
  const other = indexed(view, receipts[0].sourceMatchUpId);
  return (
    !!other &&
    other.matchUpId !== sourceId &&
    other.loserMatchUpId === target.matchUpId &&
    other.matchUpStatus === target.matchUpStatus
  );
}

function refuseClear(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  if (!view.line && !isClearOutcome(request, view.matchUpTieId)) return undefined;
  const resumesTally = view.isTeam && request.flags.enableAutoCalc;
  const entered = !view.line && !view.targets.selectionMade && !resumesTally ? enteredLoserExit(view) : undefined;
  const refusal = view.line
    ? heldByLoserAward(request, view)
    : clearRefusal({
        remainingWinner: view.releasedExit?.result.winningSide,
        activeDownstream: (view.activeDownstream && !resumesTally) || !!entered,
        propagatedExit: view.propagatedExitStands && !pendingOtherLoss(view, request.matchUpId),
        blockingMatchUpId: view.clearBlockedBy ?? entered,
        matchUp: view.existing,
      });
  return refusal && refuse(10, refusal.error, refusal.context && { context: refusal.context });
}

/** the TEAM dual under auto-calc, row 5's TEAM clause, row 11 */
function refuseScore(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { matchUpStatus, winningSide, score, flags } = request;

  if (view.isTeam && flags.enableAutoCalc && view.activeDownstream) {
    const projected = view.dualProjection?.projectedWinningSide;
    if (projected !== view.existing.winningSide)
      // v1 (`handleTeamAutoCalc`) names the stored dual beside the call's winningSide (`namesMatchUp`)
      return refuse(14, CANNOT_CHANGE_WINNING_SIDE, {
        context: { winningSide, blockingMatchUpId: view.blockingResult?.() },
        namesMatchUp: true,
      });
  }

  if (view.isTeam && matchUpStatus === AWAITING_RESULT)
    return refuse(5, INVALID_VALUES, { info: 'Not supported for matchUpType: TEAM' });

  if (score && !view.isTeam && !flags.disableScoreValidation) {
    const result = validateScore({
      scoreDomain: flags.scoreDomain,
      existingMatchUpStatus: view.existing.matchUpStatus,
      matchUpFormat: request.matchUpFormat ?? view.existing.matchUpFormat,
      matchUpStatus,
      winningSide,
      score,
    });
    if (result.error) return refuse(11, result.error, { info: result.info });
  }
  return undefined;
}

/** The deciding line and the dual it decides must refuse the same correction. */
export function blockedCorrection(request: OutcomeRequest, view: OutcomeView): Refusal {
  return refuse(22, CANNOT_CHANGE_OUTCOME, {
    info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
    context: {
      currentMatchUpStatus: view.existing.matchUpStatus,
      blockingMatchUpId: view.correctionKindBlockedBy,
      matchUpStatus: request.matchUpStatus,
    },
  });
}

// Changing the exit label can leave the entered result and both of
// its players in place. Require the same proof as the individual plan.
function keepsEnteredResult(request: OutcomeRequest, view: OutcomeView) {
  if (view.isTeam || view.line || !isDoubleExit(request.matchUpStatus) || !isDoubleExit(view.existing.matchUpStatus))
    return false;
  const outcome = withoutReasons(request) ?? request;
  const route = chooseRoute(outcome, view);
  return route && relabelledAward({ view, request: outcome, route, write: planWrite(outcome, view, route) });
}

// A first loss can fill a position the director closed by hand. The
// player who went through that BYE may already have played the next match.
function enteredBeyondHandBye(request: OutcomeRequest, view: OutcomeView) {
  const { targets } = view;
  const seat = targets.loserTargetSeat;
  if (
    view.line ||
    view.group ||
    view.existing.winningSide ||
    !request.winningSide ||
    !seat?.bye ||
    seat.byeFromPropagation ||
    targets.loserLink?.linkCondition !== FIRST_MATCHUP
  )
    return;
  const loss = planDirection(request, view, 'winner')?.loser;
  if (!loss?.arrives) return;
  const receiver = indexed(view, loss.matchUpId);
  if (receiver?.matchUpStatus !== BYE) return;
  const player = receiver.sides?.find((side) => !side.bye)?.participantId;
  const next = indexed(view, receiver.winnerMatchUpId);
  if (
    player &&
    next &&
    next.structureId === receiver.structureId &&
    next.sides?.some((side) => side.participantId === player) &&
    (hasEarnedResult(next) || isRecordedHere(next))
  )
    return next.matchUpId;
  return undefined;
}

// A carried exit needs the loser's own feed. The other position
// belongs to the winner of the preceding round, even when still open.
function refuseClosedFeed(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  return view.isTeam ? undefined : closedFeed(request, view);
}

/** The same for a team match, asked where its result has no plan: one that is planned is written as planned. */
export function refuseClosedTeamFeed(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const blockingMatchUpId = enteredBeyondHandBye(request, view);
  if (blockingMatchUpId) return refuse(10, RESULTS_DOWNSTREAM, { context: { blockingMatchUpId } });
  return closedFeed(request, view);
}

function closedFeed(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { loserTargetSeat: seat, loserTargetDrawPosition: position, loserMatchUpId } = view.targets;
  if (
    view.line ||
    view.targets.loserLink?.linkCondition ||
    !seat?.bye ||
    seat.byeFromPropagation ||
    !position ||
    !request.winningSide ||
    !propagatesSingleExit(request)
  )
    return;
  const target = indexed(view, loserMatchUpId);
  if (!target?.hasFedDrawPosition || target.matchUpStatus !== BYE || !target.winnerMatchUpId) return;
  const loss = planDirection(request, view, 'winner')?.loser;
  // A double exit can leave a winner with no loser to send.
  if (!loss?.arrives) return;
  return refuse(5, INVALID_VALUES, {
    info: `A hand-placed BYE at draw position ${position} blocks the losing ${view.isTeam ? 'team' : 'player'}'s exit into matchUp ${target.matchUpId}.`,
  });
}

function refuseLinkedChange(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { winningSide } = request;
  const blockingMatchUpId = !view.isTeam && enteredBeyondHandBye(request, view);
  if (blockingMatchUpId) return refuse(10, RESULTS_DOWNSTREAM, { context: { blockingMatchUpId } });
  // row 22, asked just before row 12
  const linked = linkedAwardBlocker(request, view);
  if (linked?.blockingMatchUpId) {
    if (winningSide !== view.existing.winningSide)
      return refuse(14, CANNOT_CHANGE_WINNING_SIDE, {
        context: { winningSide, blockingMatchUpId: linked.blockingMatchUpId },
        namesMatchUp: true,
      });
    return blockedCorrection(request, { ...view, correctionKindBlockedBy: linked.blockingMatchUpId });
  }
  if (view.correctionKindBlockedBy && (!linked || view.correctionKindBlockedBy !== view.targets.loserMatchUpId)) {
    const held = view.correctionKindBlockedBy === view.targets.loserMatchUpId && heldBeyondDoubleExit(request, view);
    return blockedCorrection(request, held ? { ...view, correctionKindBlockedBy: held } : view);
  }
  const target = openWinnerTarget(view, request);
  if (target?.winningSide && checkScoreHasValue({ score: target.score }))
    return blockedCorrection(request, { ...view, correctionKindBlockedBy: target.matchUpId });
  // Filling a loser's position for the first time still changes who
  // played there. An entered exit protects it just as a score does.
  const previous = view.existing.winningSide;
  if (
    winningSide &&
    winningSide !== previous &&
    (previous === 1 || previous === 2) &&
    !view.line &&
    !view.targets.selectionMade &&
    view.targets.loserTargetSeat?.free &&
    view.targets.sideParticipantIds[previous] &&
    !storedLoserId(view)
  ) {
    const receiver = enteredLoserExit(view);
    if (receiver && propagatesSingleExit(request) && !isExit(view.existing.matchUpStatus))
      return blockedCorrection(request, { ...view, correctionKindBlockedBy: receiver });
    if (receiver)
      return refuse(14, CANNOT_CHANGE_WINNING_SIDE, {
        context: { winningSide, blockingMatchUpId: receiver },
        namesMatchUp: true,
      });
  }
  return undefined;
}

const clearsUndirectedLine = (request: OutcomeRequest, { line }: OutcomeView) =>
  !!line && !line.dualWinningSide && isClearOutcome(request);

function incompatibleStatus(view: OutcomeView, winningSide: OutcomeRequest['winningSide']): Refusal {
  const blockingMatchUpId = view.blockingResult?.();
  return refuse(9, INCOMPATIBLE_MATCHUP_STATUS, {
    ...(blockingMatchUpId && { context: { blockingMatchUpId } }),
    extra: { activeDownstream: true, winningSide },
  });
}

/** § 2.1 (row 6's second clause), row 12, and row 9's two downstream conditions */
function refuseAgainstDraw(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { matchUpStatus, winningSide, flags } = request;
  const { participants } = view;
  if (participants.positionsIncomplete && (winningSide || isAnyExit(matchUpStatus) || !noScoreSubmitted(request.score)))
    return refuse(33, MISSING_ASSIGNMENTS, {
      info: 'All positions in the structure must be assigned before entering a result.',
    });

  // A walkover or a default on a line is given to a player of a team that is there, or against one. The team opposite
  // may still have to come, whatever the scoring policy requires.
  const lineExit =
    !!view.line?.missesTeam &&
    !view.line.withoutTeams &&
    !!matchUpStatus &&
    EXITS.has(matchUpStatus) &&
    !isDoubleExit(matchUpStatus);

  const unplayedAward = view.line?.teamsSeated && !!winningSide && unplayedLine(request);

  if (participants.requireForScoring && !lineExit && !unplayedAward) {
    const exitWithOne =
      !!matchUpStatus &&
      EXITS.has(matchUpStatus) &&
      participants.count === 1 &&
      (!!flags.propagatingExit || !winningSide || participants.exitAwardable) &&
      // a direct double exit needs both seats reached; only the cascade's own write is waived
      (!!flags.propagatingExit || !isDoubleExit(matchUpStatus));
    const directing = matchUpStatus ? participantsRequiredMatchUpStatuses.includes(matchUpStatus) : !!winningSide;
    if (!exitWithOne && directing && !participants.required)
      return refuse(6, INVALID_MATCHUP_STATUS, {
        info: 'matchUpStatus requires assigned participants',
        context: { matchUpStatus, requiredParticipants: participants.required },
      });
  }

  // row 6's BYE clause: a matchUp opposite a BYE, or a line of a TEAM dual that is one, takes no result, under any policy
  if (view.resultOppositeABye)
    return refuse(6, INVALID_MATCHUP_STATUS, resultOppositeAByeDetail({ matchUpStatus, winningSide }));

  // row 33: a TEAM line won by a side of its dual that holds no team (v1's `checkParticipants` caller asks it next)
  if (participants.requireForScoring && !flags.propagatingExit && view.line?.winnerSeatEmpty && !lineExit)
    return refuse(33, MISSING_ASSIGNMENTS, lineWinnerSeatEmptyDetail(winningSide));

  const blocked = refuseLinkedChange(request, view);
  if (blocked) return blocked;

  if (view.feedEligibilityBlockedBy)
    return refuse(12, CANNOT_CHANGE_FEED_ELIGIBILITY, {
      info: 'the loser of the linked round has already been directed under the previous outcome',
      context: {
        currentMatchUpStatus: view.existing.matchUpStatus,
        blockingMatchUpId: view.feedEligibilityBlockedBy,
        matchUpStatus,
      },
    });

  if (view.line?.projectsByeWinner) return refuse(6, INVALID_MATCHUP_STATUS, { info: 'a BYE cannot win a TEAM dual' });

  if (!view.matchUpTieId) {
    const nonDirecting = !!matchUpStatus && isNonDirectingMatchUpStatus({ matchUpStatus });
    // v1 (`checkDownstreamCompatibility`) returns `activeDownstream` and `winningSide` beside `error`, not in a context
    if (
      view.activeDownstream &&
      !winningSide &&
      (nonDirecting || isDoubleExit(matchUpStatus)) &&
      !keepsEnteredResult(request, view)
    )
      return blockedClear(view) ?? incompatibleStatus(view, winningSide);
    const directing = isDirectingMatchUpStatus({ matchUpStatus });
    if (winningSide && winningSide === view.existing.winningSide && matchUpStatus && !directing)
      return refuse(9, INCOMPATIBLE_MATCHUP_STATUS, {
        info: 'winningSide must include directing matchUpStatus',
        context: { directingMatchUpStatus: directing, matchUpStatus },
      });
  }
  return undefined;
}

/**
 * rows 16, 25 and 27: the schedule the call carries, refused by v1's writer before the outcome lands, after the draw's
 * checks and before the dispatch, where v1 asks it (`setMatchUpState`'s `validateOnly` pass). v1's result is returned
 * whole. Row 29: any other code that pass raises (a stop, resume or end time out of order, a venue not found, a court
 * order not a number, ...), which v1 returns as it stands (`if (check.error) return check`), so v2 does too. It
 * was left to `scheduleReason`'s abstention, but the decision is compared before any abstention: v1 refused, v2
 * accepted, a divergence
 */
function refuseSchedule(view: OutcomeView): Refusal | undefined {
  const refused = view.scheduleRefusal;
  if (!refused) return undefined;
  const { error, ...rest } = refused;
  if (error.code === INVALID_TIME.code) return refuse(16, INVALID_TIME, rest);
  if (error.code === INVALID_DATE.code) return refuse(25, INVALID_DATE, rest);
  if (error.code === ANACHRONISM.code) return refuse(27, ANACHRONISM, rest);
  return refuse(29, error, rest);
}

/** § 3's dispatch: rows 13 to 15, and the swap that is accepted instead of refused */
function refuseDispatch(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { winningSide, matchUpStatus, flags } = request;
  const { existing, line } = view;
  const dualWinningSideChange = view.isTeam
    ? flags.enableAutoCalc && view.dualProjection?.projectedWinningSide !== existing.winningSide
    : !!line && line.projectedWinningSide !== line.dualWinningSide;

  if (
    flags.allowChangePropagation &&
    !view.isTeam &&
    !dualWinningSideChange &&
    isBracketWinnerSwap(existing, winningSide, view.matchUpTieId)
  ) {
    // row 26: the swap would place a loser on, or take one off, a FIRST_MATCHUP-fed seat that has played on; v1 asks it
    // before the swap writes anything (`swapWinnerLoser`)
    if (view.swapMeetsActivePosition)
      return refuse(26, DRAW_POSITION_ACTIVE, {
        info: 'the swap would change who holds a FIRST_MATCHUP-fed seat that has played on',
      });
    return undefined;
  }

  if (line?.autoCalcDisabled && isDoubleExit(line.dualMatchUpStatus) && view.activeDownstream)
    return (
      blockedClear(view) ??
      refuse(13, CANNOT_CHANGE_OUTCOME, {
        info: 'the dual holds a double exit whose produced result has been played on',
        context: { dualMatchUpId: line.dualMatchUpId, dualMatchUpStatus: line.dualMatchUpStatus },
      })
    );

  // row 14 (and line-decided duals): a line whose tally would take away its dual's winner, sent on
  // to a played-on downstream
  if (
    lineTakesPlayedOnDualWinner({
      projectedWinningSide: line?.projectedWinningSide,
      autoCalcDisabled: line?.autoCalcDisabled,
      dualWinningSide: line?.dualWinningSide,
      lineDecided: line?.dualLineDecided,
      declaredWinnerPlayedOn: view.declaredWinnerPlayedOn,
      activeDownstream: view.activeDownstream,
      isLine: !!line,
    })
  )
    return (
      blockedClear(view) ??
      refuse(14, CANNOT_CHANGE_WINNING_SIDE, {
        info: "the line would take away its dual's winner, whose downstream has been played on",
        context: { winningSide, blockingMatchUpId: view.blockingResult?.() },
        namesMatchUp: true,
      })
    );

  const hasPropagated = !!existing.winningSide || isDoubleExit(existing.matchUpStatus);
  if (!view.activeDownstream || !hasPropagated) return undefined;

  // a TEAM dual's call that turns auto-calc on is dispatched with the winner its lines project in place of the call's
  // (`handleTeamAutoCalc`): where they project none, the call names no winner, whatever it was given
  const autoCalculated = view.isTeam && !!flags.enableAutoCalc;
  const projected = autoCalculated ? view.dualProjection?.projectedWinningSide : undefined;
  const matchUpWinner =
    (!autoCalculated && winningSide && !view.matchUpTieId) || line?.projectedWinningSide || projected;
  if (matchUpWinner) {
    const effectiveWinningSide = view.isTeam && flags.enableAutoCalc ? projected : winningSide;
    // a line whose own winner stands still changes a dual its lines tally to the other side (`changedWinnerRefusal`)
    const dualChanges = !!view.matchUpTieId && dualWinningSideChange && !line?.autoCalcDisabled;
    if (
      (effectiveWinningSide === existing.winningSide && !dualChanges) ||
      (view.matchUpTieId && !dualWinningSideChange)
    )
      return undefined;
    const blocked = blockedClear(view);
    if (blocked) return blocked;
    // rows 14 and 13, each written as its literal so `verify:outcome-spec` reads both. v1
    // (`winningSideWithDownstreamDependencies`) names the stored matchUp beside the winningSide (`namesMatchUp`)
    const context = { winningSide: effectiveWinningSide };
    return existing.winningSide
      ? refuse(14, CANNOT_CHANGE_WINNING_SIDE, {
          context: { ...context, blockingMatchUpId: view.blockingResult?.() },
          namesMatchUp: true,
        })
      : refuse(13, CANNOT_CHANGE_OUTCOME, { context, namesMatchUp: true });
  }
  if (isDirectingMatchUpStatus({ matchUpStatus }) || line?.autoCalcDisabled) return undefined;
  return blockedClear(view) ?? refuse(15, NO_VALID_ACTIONS);
}

/**
 * The refusals v1's two writers raise after the dispatch, before their first write (both were apply-stage codes,
 * deferred, until then). `removeDirectedParticipants` refuses a score without a winner, or a winner's removal, on a
 * matchUp (a line's dual) holding no drawPositions and not ad hoc: row 24's removal clause, which v1 asks before the
 * dual's writes (`removesDirected`). `attemptToSetMatchUpStatus`
 * refuses the routes § 3 names `refused`: a BYE on a matchUp none of whose drawPositions holds a bye assignment
 * (`attemptToSetMatchUpStatusBYE`, row 28), and the fallthrough no route accepts (an exit named with no winner, row 6).
 * § 3's `unrecognized` and `not directing` rows are not reached: every status row 6 lets through is directing or
 * non-directing (`applyStageCodesRuled.test.ts`), so a `refused` route here that is not the BYE's is the fallthrough.
 */
function refuseRoute(given: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  // a TEAM dual's call that turns auto-calc on is dispatched with the winner and score its lines project, whatever
  // the call names (v1's `handleTeamAutoCalc`): an exit entered with a winner the lines do not project has none
  const projection = view.isTeam && given.flags.enableAutoCalc ? view.dualProjection : undefined;
  const request = projection
    ? { ...given, winningSide: projection.projectedWinningSide, score: projection.score }
    : given;
  // a TEAM dual's single exit entered with a winner by a call that turns auto-calc on, the lines projecting no winner:
  // an exit with no winner, or beside a winner it does not name; refused before anything is written,
  // whether the dual is decided or not and whether the exit carries or not. A dual scored by hand (the call
  // disables auto-calc, or names neither flag) is not projected and keeps the winner it names
  if (projection && !projection.projectedWinningSide && isExit(given.matchUpStatus) && !!given.winningSide)
    return refuse(6, INVALID_MATCHUP_STATUS, { info: 'matchUpStatus: ' + given.matchUpStatus });
  const route = chooseRoute(request, view);
  // a line under manual scoring (the dual's auto-calc disabled) goes to `attemptToModifyScore`, not the removal
  // nor is a line cleared under a dual that holds no winner: the dual sent nobody on, so nothing is taken back
  if (route === 'remove-directed')
    return view.removalMissingDrawPositions && !view.line?.autoCalcDisabled && !clearsUndirectedLine(request, view)
      ? refuse(24, MISSING_DRAW_POSITIONS)
      : undefined;
  // a decided result turned into a double exit takes back what it directed first, through the same removal: on a
  // matchUp holding no drawPositions v1 refuses there, before it writes (record soak 2026-11-18, class D5's residue)
  if (route === 'completed-to-double-exit' && !view.line && view.removalMissingDrawPositions)
    return refuse(24, MISSING_DRAW_POSITIONS);
  // a line whose dual holds no drawPositions, the line directing it or taking back what it directed (v1's
  // `attemptToSetWinningSide`, before either path writes)
  if (route === 'winner' && view.line)
    return lineDirectsUnfedDual({
      dualUnfed: !!view.removalMissingDrawPositions,
      dualWinningSideChange: dualWinningSideChange(request, view),
      projectedWinningSide: view.line.projectedWinningSide,
      autoCalcDisabled: view.line.autoCalcDisabled,
      dualWinningSide: view.line.dualWinningSide,
      lineWinningSide: view.existing.winningSide,
      winningSide: request.winningSide,
    })
      ? refuse(24, MISSING_DRAW_POSITIONS)
      : undefined;
  if (route !== 'refused') return undefined;
  const { matchUpStatus } = request;
  if (matchUpStatus === BYE) return refuse(28, INVALID_MATCHUP_STATUS_BYE, { info: 'matchUp does not include BYE' });
  return refuse(6, INVALID_MATCHUP_STATUS, { info: 'matchUpStatus: ' + matchUpStatus });
}

// A reversed pair is valid when each incoming winner accounts for a
// different seat. Two winners claiming the same occupied seat cannot
// identify the exit receipt, even when the caller permits old keys.
function sharedWinnerSeat(receiver: HydratedMatchUp, matches: HydratedMatchUp[]) {
  const seats = positionsOf(receiver);
  if (seats.length !== 2 || new Set(seats).size !== 2) return false;
  const incoming = matches.filter(
    (m) => m.structureId === receiver.structureId && m.winnerMatchUpId === receiver.matchUpId,
  );
  if (incoming.length !== 2 || incoming[0].matchUpId === incoming[1].matchUpId) return false;
  return seats.some((position) => incoming.every((m) => m.drawPositions?.includes(position)));
}

// Only follow the path of the carried loser. A BYE or an awarded
// walkover can carry the exit onward through more than one round.
export function carriedFeederRefusal(
  request: OutcomeRequest,
  view: OutcomeView,
  route: Route | undefined,
  loser: DirectionPlan['loser'],
) {
  if (
    view.isTeam ||
    !loser?.arrives ||
    loser.retainedCarry ||
    (route !== 'winner' && route !== 'swap') ||
    !propagatesSingleExit(request)
  )
    return;
  const matches = view.inContextDrawMatchUps ?? [];
  let feeder = indexed(view, loser.matchUpId);
  const visited = new Set<string>();
  while (feeder?.winnerMatchUpId && !visited.has(feeder.matchUpId)) {
    const award = feeder.matchUpStatus === WALKOVER || feeder.matchUpStatus === DEFAULTED;
    if (feeder.matchUpStatus !== BYE && (!award || isRecordedHere(feeder))) return;
    visited.add(feeder.matchUpId);
    const receiver = indexed(view, feeder.winnerMatchUpId);
    if (!receiver || receiver.structureId !== feeder.structureId) return;
    if (sharedWinnerSeat(receiver, matches)) return feederConflict(receiver.matchUpId, matches);
    feeder = receiver;
  }
  return undefined;
}

// A round can receive both its players through outside links. A
// result here or on either path leading to it must not rely on a
// player who has not come through one of those links.
function refuseUnearnedPlace(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { drawDefinition: draw } = view;
  if (
    view.isTeam ||
    view.line ||
    view.group ||
    view.targets.qualifierRound ||
    !draw?.links?.length ||
    view.targets.source.roundNumber !== 1 ||
    isClearOutcome(request) ||
    !(request.winningSide || isDoubleExit(request.matchUpStatus) || checkScoreHasValue({ score: request.score }))
  )
    return;
  const source = view.targets.source.structureId;
  if (
    !view.targets.winnerLink &&
    !draw.links.some((link) => link.target.structureId === source && link.target.roundNumber === 1)
  )
    return;
  const pending = new Set([request.matchUpId]);
  for (const id of pending) {
    const match = indexed(view, id);
    if (!match || match.roundNumber !== 1) continue;
    const structure = draw.structures?.find((s) => s.structureId === match.structureId);
    if (!structure) continue;
    const wrong = unearnedLinkedSeats(draw, structure);
    if (wrong?.length)
      return refuse(5, INVALID_VALUES, {
        info: `A player in matchUp ${id} has not earned that place from either feeder.`,
      });
    if (match.winnerMatchUpId) pending.add(match.winnerMatchUpId);
    if (match.loserMatchUpId) pending.add(match.loserMatchUpId);
  }
  return undefined;
}

// A line is played between two teams. Its players may still be unknown where the policy allows it, a team may not.
function refuseLineWithoutTeams(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { matchUpStatus, winningSide, score, flags } = request;
  if (!view.line?.missesTeam || flags.propagatingExit) return undefined;
  // a retirement is play, a walkover or a default is not: it needs one team, whose player it is given to or against
  if (matchUpStatus && EXITS.has(matchUpStatus)) {
    if (!view.line.withoutTeams) return undefined;
    return refuse(33, MISSING_ASSIGNMENTS, { info: 'a TEAM line takes no walkover or default before a team is there' });
  }
  if (!winningSide && !checkScoreHasValue({ score })) return undefined;
  return refuse(33, MISSING_ASSIGNMENTS, { info: 'a TEAM line is played between two teams: its dual is short of one' });
}

// A result needs an opponent who is known. A walkover or default can still be awarded to the empty side, for whoever
// arrives there, since the participant who is out is known.
function refuseAwaitedOpponent(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  const { matchUpStatus, winningSide, score, flags } = request;
  if (view.line || flags.propagatingExit) return undefined;
  const exit = !!matchUpStatus && EXITS.has(matchUpStatus);
  if (!winningSide && !exit && !checkScoreHasValue({ score })) return undefined;
  // named without a winner, it waits for the arrival as well
  const single = exit && !isDoubleExit(matchUpStatus);
  const allowed = (sides: number[]) => single && sides.length === 1 && (!winningSide || sides.includes(winningSide));
  const awaited = awaitedSides(view, request.matchUpId, allowed);
  if (!awaited.length || allowed(awaited)) return undefined;
  return refuse(33, MISSING_ASSIGNMENTS, { info: 'an opponent still has to come from another matchUp' });
}

// Check only the submitted winner. A line, an exit or a clear can also
// produce a team winner during planning, without naming one by hand.
export function refuseTeamWinner(
  request: OutcomeRequest,
  { drawDefinition, event, matchUpsMap }: BuildViewArgs,
  view: OutcomeView,
): Refusal | undefined {
  const { winningSide, matchUpStatus, matchUpId, score, flags } = request;
  if (!view.isTeam || !winningSide) return;
  // Exits and called-off results follow their own rules when the lines are projected.
  if (isAnyExit(matchUpStatus) || matchUpStatus === ABANDONED || matchUpStatus === CANCELLED) return;
  // Switching back to the lines is a request to project their result.
  // A submitted winner would otherwise be silently replaced by that projection.
  if (flags.enableAutoCalc) return namedTeamWinnerRefusal();
  if (!matchUpId || !drawDefinition || flags.disableAutoCalc) return;
  if (!view.teamWinnerFromLines) {
    if (flags.disableAutoCalc !== false) return;
    const { matchUp } = findDrawMatchUp({ matchUpId, drawDefinition, matchUpsMap, event, inContext: false });
    return matchUp && manualScoring(matchUp) ? namedTeamWinnerRefusal() : undefined;
  }
  // On an automatic match disableAutoCalc false leaves the scoring source alone.
  if ((!matchUpStatus || matchUpStatus === COMPLETED) && isDecidedOutsideScore(score)) {
    const { matchUp, structure } = findDrawMatchUp({ matchUpId, drawDefinition, matchUpsMap, event, inContext: false });
    if (matchUp && decidesLevelTeamMatch(score, { matchUp, drawDefinition, structure, event, matchUpsMap })) return;
  }
  return namedTeamWinnerRefusal();
}

function namedTeamWinnerRefusal() {
  return refuse(6, INVALID_MATCHUP_STATUS, {
    info: 'Automatic scoring takes the team winner from its lines. Disable automatic scoring to enter a winner by hand.',
  });
}

// Only placement can give a match a BYE. Check the caller's status
// after the existing guards, even when the line already holds a BYE.
export function refuseSubmittedBye({ matchUpStatus, flags }: OutcomeRequest): Refusal | undefined {
  if (matchUpStatus !== BYE || flags.propagatingExit) return undefined;
  return refuse(6, INVALID_MATCHUP_STATUS, { context: { matchUpStatus } });
}

// Check the submitted clear and its origin before testing the result that will stand in its place.
export function refuseSubmittedResult(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  return refuseCall(request, view) ?? refuseStatus(request, view) ?? refuseAgainstExisting(request, view);
}

export function refuseOutcome(request: OutcomeRequest, view: OutcomeView): Refusal | undefined {
  return (
    refuseSubmittedResult(request, view) ??
    refuseScore(request, view) ??
    refuseAgainstDraw(request, view) ??
    refuseSchedule(view) ??
    (view.missingDrawPositions ? refuse(24, MISSING_DRAW_POSITIONS) : undefined) ??
    (view.heldSeat ? refuse(31, view.heldSeat.error, { context: view.heldSeat.context }) : undefined) ??
    refuseDispatch(request, view) ??
    refuseRoute(request, view) ??
    refuseUnearnedPlace(request, view) ??
    refuseLineWithoutTeams(request, view) ??
    refuseAwaitedOpponent(request, view) ??
    refuseClosedFeed(request, view) ??
    (view.dualProjection?.missingTeams ? refuse(32, MISSING_ASSIGNMENTS) : undefined)
  );
}
