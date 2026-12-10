import type { ScoreDomain } from '@Types/policyShapes';
import { feedEligibilityChange, lineFeedEligibilityChange } from '@Mutate/matchUps/matchUpStatus/feedEligibilityGuard';
import { missingDrawPositionsRefusal, isUndirectedDrawnOutcome } from '@Query/matchUp/missingDrawPositionsRefusal';
import { addMatchUpScheduleItems, scheduleRefusal } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import { removalMissingDrawPositions } from '@Mutate/matchUps/drawPositions/removeDirectedParticipants';
import { isDirectingMatchUpStatus, isNonDirectingMatchUpStatus } from '@Query/matchUp/checkStatusType';
import { resolveRotatingPartnerOutcome } from '@Query/drawDefinition/resolveRotatingPartnerOutcome';
import { declaredWinnerPlayedOn, lineTakesPlayedOnDualWinner } from './lineTakesPlayedOnDualWinner';
import { qualifierReplacementRefusal } from '@Mutate/drawDefinitions/matchUpGovernor/replaceQualifier';
import {
  qualifierPlacementRefusal,
  type QualifierOutcome,
} from '@Mutate/drawDefinitions/matchUpGovernor/placeQualifier';
import { refreshArrivals } from '@Mutate/drawDefinitions/matchUpGovernor/attemptToSetWinningSide';
import { hasPropagatedExitDownstream } from '@Query/drawDefinition/hasPropagatedExitDownstream';
import { getMatchUpStatusScopeViolation } from '@Query/matchUps/getMatchUpStatusScopeViolation';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { levelDualDecisionRefusal } from '@Mutate/matchUps/matchUpStatus/levelDualDecision';
import { feederReceiptKey, fedSeatReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { correctionKindChange } from '@Mutate/matchUps/matchUpStatus/correctionKindGuard';
import { relabelWithoutDirection } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { getProjectedDualWinningSide } from '@Query/matchUp/getProjectedDualWinningSide';
import { projectTeamOutcome } from '@Query/matchUp/tieMatchUpScore/projectTeamOutcome';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { ensureGoesTo, holdGoesTo, type GoesToHold } from '@Query/matchUps/addGoesTo';
import { updateTieMatchUpScore } from '@Mutate/matchUps/score/updateTieMatchUpScore';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { clearDualLineResults } from '@Mutate/matchUps/score/clearDualLineResults';
import {
  assignedSeatsHeld,
  exitAwardable,
  lineWinnerSeatEmpty,
  lineWinnerSeatEmptyDetail,
} from '@Helpers/outcome/exitAwardable';
import { collectionChoiceOutcomeRefusal } from '@Query/matchUp/collectionChoice';
import { swapWinnerLoser } from '@Mutate/matchUps/drawPositions/swapWinnerLoser';
import { resolveScoringFormat } from '@Query/hierarchical/resolveScoringFormat';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { ensureSideLineUps } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { isDeciderStructure } from '@Query/drawDefinition/deciderStructures';
import { validateDrawTallyOptions } from '@Validators/validateTallyPolicy';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { isPartialDualScore } from '@Scoring/analysis/isPartialDualScore';
import { isBracketWinnerSwap } from '@Query/matchUp/isBracketWinnerSwap';
import { getMalformedRoundLink } from '@Query/drawDefinition/linkGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { heldSeatRefusal } from '@Query/matchUp/heldSeatRefusal';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { validateScore } from '@Scoring/analysis/validateScore';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { dualKeepsOwnDecision } from './dualKeepsOwnDecision';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { isDoubleExit, isExit } from '@Validators/isExit';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { clearsABye, resultOppositeABye, resultOppositeAByeDetail } from '@Query/matchUp/clearsABye';
import { findStructure } from '@Acquire/findStructure';
import { isObject } from '@Tools/objects';
import {
  buildCarriedExitProvenance,
  mergeSideExitProvenance,
  rewritesCarriedExit,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import {
  noDownstreamDependencies,
  refusesStatusRoute,
  removesDirected,
} from '@Mutate/drawDefinitions/matchUpGovernor/noDownstreamDependencies';
import {
  applyScoredTime,
  dualHeldOwnResult,
  entersOwnDualResult,
} from '@Mutate/matchUps/matchUpStatus/reconcileScoredTimes';

// constants and types
import type { CallStatusReasons, RetainedStatusCodes } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import type { PositionTargets } from '@Query/matchUp/positionTargets';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';
import {
  CANNOT_CHANGE_FEED_ELIGIBILITY,
  CANNOT_CHANGE_WINNING_SIDE,
  CANNOT_CHANGE_OUTCOME,
  INCOMPATIBLE_MATCHUP_STATUS,
  INVALID_MATCHUP_STATUS,
  INVALID_VALUES,
  MATCHUP_NOT_FOUND,
  MATCHUP_STATUS_OUT_OF_SCOPE,
  MISSING_DRAW_DEFINITION,
  MISSING_ASSIGNMENTS,
  MISSING_DRAW_POSITIONS,
  MISSING_TARGET_LINK,
  MISSING_TOURNAMENT_RECORD,
  NO_VALID_ACTIONS,
  PROPAGATED_EXITS_DOWNSTREAM,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import {
  MatchUpsMap,
  PolicyDefinitions,
  MatchUpOutcome,
  MatchUpScheduleRequest,
  ResultType,
} from '@Types/factoryTypes';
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
import {
  DrawDefinition,
  DrawLink,
  Event,
  MatchUp,
  MatchUpStatusUnion,
  Score,
  Structure,
  TieFormat,
  Tournament,
} from '@Types/tournamentTypes';
import {
  POLICY_TYPE_PROGRESSION,
  POLICY_TYPE_SCORING,
  POLICY_TYPE_ROUND_ROBIN_TALLY,
} from '@Constants/policyConstants';

// Reverting a validated-COMPLETED matchUp to one of these "still live / paused"
// statuses (without providing a new outcome) would silently strip its result and
// un-advance the draw — the class of bug behind stranded LIVE-with-score matches.
const REVERT_GUARDED_STATUSES = new Set([IN_PROGRESS, SUSPENDED]);

type SetMatchUpStateArgs = {
  tournamentRecords?: { [key: string]: Tournament };
  /** a caller that already built the draw's matchUp map hands it over rather than having it rebuilt */
  matchUpsMap?: MatchUpsMap;
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  matchUpStatus?: MatchUpStatusUnion;
  allowChangePropagation?: boolean;
  disableScoreValidation?: boolean;
  /** the values a score may take, resolved by setMatchUpStatus */
  scoreDomain?: ScoreDomain;
  projectedWinningSide?: number;
  /** set from the tie context (`resolveTieMatchUpContext`) for a line: the tally's own projection, its score, the dual */
  talliedWinningSide?: number;
  projectsByeWinner?: boolean;
  projectedDualScore?: Score;
  dualMatchUp?: HydratedMatchUp;
  keepsDualDecision?: boolean;
  dualLineDecided?: boolean;
  propagateExitStatus?: boolean;
  /** set ONLY by `setMatchUpStatus`, which holds the draw's missing edges and announces them itself (`announceGoesTo`) */
  edgesHeld?: boolean;
  /** set ONLY by `progressExitStatus` — see `checkParticipants` */
  propagatingExit?: boolean;
  /** a director's single exit beside an unreached seat, written pending (`recordedPendingExit`) */
  recordsPendingExit?: boolean;
  propagateRetirementAsExit?: boolean;
  /** the call's own reasons, set by `setMatchUpStatus` (`writeStatusReasons`) */
  statusReasons?: CallStatusReasons;
  /** set ONLY by engine writers that keep the reasons a matchUp holds — see `attributeRetainedStatusCodes` */
  retainedStatusCodes?: RetainedStatusCodes;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  autoCalcDisabled?: boolean;
  disableAutoCalc?: boolean;
  enableAutoCalc?: boolean;
  matchUpFormat?: string;
  matchUpTieId?: string;
  tieMatchUpId?: string;
  removeScore?: boolean;
  winningSide?: number;
  matchUpId: string;
  schedule?: MatchUpScheduleRequest;
  notes?: string;
  outcome?: MatchUpOutcome;
  event?: Event;
  score?: Score;
};

/**
 * Removed from the engine surface in 8.0.0 (a call through an engine returns `METHOD_REMOVED`). This is the INTERNAL
 * state writer behind `setMatchUpStatus`: it skips the policy resolution of the three propagation
 * flags, the score-string derivation, the format validation and the exit-propagation cascade that
 * the public entry performs, so a consumer calling it directly gets a result the draw may not
 * agree with. The golden corpus found no caller outside this repository (outcome-pipeline spec
 * § 8). Internal callers (`resetAdHocMatchUps`, `removeCollectionDefinition`) keep importing it;
 * consumers call `setMatchUpStatus`.
 */
export function setMatchUpState(params: SetMatchUpStateArgs): any {
  // A REFUSED CALL STORES NONE OF THE MISSING EDGES: what `ensureGoesTo` writes below is held, and
  // written back if the call returns an error. See `holdGoesTo`.
  const hold = holdGoesTo({ drawDefinition: params.drawDefinition, matchUpsMap: params.matchUpsMap });
  const result = writeMatchUpState(params);
  if (result?.error) hold?.release();
  // a call that succeeds and wrote the edges announces the draw once; a caller holding them itself announces them
  else if (!params.edgesHeld) announceGoesTo({ hold, ...params });
  return result;
}

/**
 * A CALL THAT REPAIRS A DRAW'S MISSING EDGES ANNOUNCES THE DRAW ONCE. Missing edges most likely come from
 * hand-assembled draws and are themselves an edge case.
 *
 * One `MODIFY_DRAW_DEFINITION`, keyed by the draw, not a `MODIFY_MATCHUP` per matchUp whose only change is an edge: a
 * subscriber told the draw changed re-projects it, edges included. Sent only by a call that succeeds and only when the
 * edges were written (`hold.written`); a refused call writes them back and announces nothing, so this is asked only
 * once the call's own refusals are behind it.
 */
export function announceGoesTo({
  tournamentRecord,
  drawDefinition,
  event,
  hold,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  hold?: GoesToHold;
  event?: Event;
}) {
  if (!drawDefinition || !hold?.written()) return;
  modifyDrawNotice({ drawDefinition, tournamentId: tournamentRecord?.tournamentId, eventId: event?.eventId });
}

/**
 * What the status routes are handed (`swapWinnerLoser`, `noDownstreamDependencies` and the routes it dispatches to): the
 * call's parameters with the matchUp, its structure and its targets resolved. Each is required: the call is refused
 * before this is built when the matchUp, its structure or its targets cannot be found.
 */
export type OutcomeContext = SetMatchUpStateArgs & {
  inContextMatchUp: HydratedMatchUp;
  inContextDrawMatchUps: HydratedMatchUp[];
  targetData: PositionTargets;
  dualWinningSideChange?: boolean;
  matchUpsMap: MatchUpsMap;
  structure: Structure;
  matchUp: MatchUp;
  /** a qualifying final's winner, to be placed in a reserved MAIN seat (`placeQualifier`) */
  qualifierAdvancing?: boolean;
  /** a qualifying final's winner changed, to be replaced in its MAIN seat (`replaceQualifier`) */
  qualifierChanging?: boolean;
  /** a qualifying final's winner removed (`removeQualifier`) */
  removingQualifier?: boolean;
  tieFormat?: TieFormat;
} & ({ isCollectionMatchUp: true; matchUpTieId: string } | { isCollectionMatchUp?: false });

type TeamPlan = { apply: () => void; refusal?: { error: typeof MISSING_ASSIGNMENTS } };

function writeMatchUpState(params: SetMatchUpStateArgs) {
  const stack = 'setMatchUpStatus';

  const rotating = resolveRotatingPartnerOutcome(params);
  if (rotating.error) return rotating;
  params = { ...params, ...rotating };

  // always clear score if DOUBLE_WALKOVER or WALKOVER
  if (isWalkoverStatus(params.matchUpStatus)) params.score = undefined;

  const {
    disableScoreValidation,
    tournamentRecord,
    disableAutoCalc,
    enableAutoCalc,
    drawDefinition,
    matchUpStatus,
    winningSide,
    matchUpId,
    event,
    score,
  } = params;

  const validationError = validateMatchUpStateInputs({ drawDefinition, matchUpStatus, winningSide });
  if (validationError) return validationError;

  const resolved = resolveMatchUpAndContext({
    matchUpsMap: params.matchUpsMap,
    removeScore: params.removeScore,
    outcome: params.outcome,
    tournamentRecord,
    drawDefinition,
    matchUpStatus,
    winningSide,
    matchUpId,
    event,
    score,
  });
  if (resolved.error) return resolved;

  const {
    matchUp,
    inContextMatchUp,
    inContextDrawMatchUps,
    matchUpsMap,
    structure,
    isTeam,
    assignedDrawPositions,
    matchUpTieId,
  } = resolved;

  const revertError = checkCompletedRevertGuard({
    inContextMatchUp,
    matchUp,
    matchUpStatus,
    winningSide,
    score,
    structure,
    drawDefinition,
    event,
  });
  if (revertError) return revertError;

  const impliedCompletionError = checkImpliedCompletionGuard({
    incomingMatchUpFormat: params.matchUpFormat,
    inContextMatchUp,
    matchUpStatus,
    winningSide,
    score,
    isTeam,
    matchUp,
    structure,
    drawDefinition,
    event,
  });
  if (impliedCompletionError) return impliedCompletionError;

  // A carried or produced exit is changed at its ORIGIN, never here; the cascade's own
  // writes are not direct. See `rewritesCarriedExit`.
  // a director's own pending exit (recorded HERE, `recordedPendingExit`) is not a carried one: it is changed here
  const carriedExit = carriedInto(params, matchUp);
  const rewrite = rewritesCarriedExit({
    existingWinningSide: matchUp.winningSide,
    existingStatus: matchUp.matchUpStatus,
    matchUpStatus,
    carriedExit,
    winningSide,
    score,
  });
  if (rewrite) {
    return decorateResult({
      result: { error: CANNOT_CHANGE_OUTCOME },
      info: 'a carried exit is changed at its origin',
      context: { matchUpStatus: matchUp.matchUpStatus },
      stack,
    });
  }

  // the matchUp's targets and what depends on it; a malformed round link in either is the answer
  const targets = downstreamOf({
    propagatingExit: params.propagatingExit,
    matchUpId: matchUpTieId || matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
    matchUpStatus,
  });
  if (targets.error) return decorateResult({ result: targets, stack });
  const { targetData, activeDownstream } = targets;
  // `getTargetsDownstream` returns the targets' own error as its result, so targets read without one are targets
  if (!targetData || targetData.error) return decorateResult({ result: { error: MISSING_TARGET_LINK }, stack });

  const context: OutcomeContext = Object.assign(params, {
    inContextDrawMatchUps,
    inContextMatchUp,
    matchUpTieId,
    matchUpsMap,
    targetData,
    structure,
    matchUp,
  });

  const isClearScore =
    matchUpStatus === TO_BE_PLAYED && score?.scoreStringSide1 === '' && score?.scoreStringSide2 === '' && !winningSide;

  const propagatedExitDownStream = hasPropagatedExitDownstream(params);

  if (propagatedExitDownStream && isClearScore) {
    return { error: PROPAGATED_EXITS_DOWNSTREAM };
  }

  // read before the dual's auto-calc rewrites the call's winner and score (`handleTeamAutoCalc`)
  const dualClear = clearsTheDual({ ...params, isTeam, matchUpTieId });

  let dualWinningSideChange;
  let teamPlan: TeamPlan | undefined;
  let unprojectedExit = false;
  if (isTeam) {
    const teamResult: any = handleTeamAutoCalc({
      tournamentRecord,
      inContextMatchUp,
      activeDownstream,
      disableAutoCalc,
      enableAutoCalc,
      drawDefinition,
      winningSide,
      matchUpsMap,
      structure,
      matchUp,
      params,
      event,
    });
    if (teamResult?.error) return teamResult;
    if (teamResult?.dualWinningSideChange !== undefined) dualWinningSideChange = teamResult.dualWinningSideChange;
    teamPlan = teamResult;
    unprojectedExit = !!teamResult.unprojectedExit;
  }

  if (isTeam && matchUpStatus && [AWAITING_RESULT].includes(matchUpStatus)) {
    return {
      info: 'Not supported for matchUpType: TEAM',
      error: INVALID_VALUES,
    };
  }

  if (score && !isTeam && !disableScoreValidation) {
    // An incoming `matchUpFormat` wins: the score being validated is the one being recorded UNDER
    // that format. This used to resolve correctly only by accident — `setMatchUpStatus` wrote the
    // format onto the matchUp before delegating here, so `matchUp.matchUpFormat` was already the
    // incoming one. That write is gone (it survived a refused outcome), so the precedence that was
    // implicit has to be stated.
    // a TEAM line's format is its collection's — see `resolveScoringFormat`
    const matchUpFormat = resolveScoringFormat({
      incoming: params.matchUpFormat,
      inContextMatchUp,
      drawDefinition,
      structure,
      matchUp,
      event,
    });

    const result = validateScore({
      scoreDomain: params.scoreDomain,
      existingMatchUpStatus: matchUp.matchUpStatus,
      matchUpFormat,
      matchUpStatus,
      winningSide,
      score,
    });
    if (result.error) return result;
  }

  const appliedPolicies = outcomePolicies(params);
  const tallyValidation = validateDrawTallyOptions(appliedPolicies[POLICY_TYPE_ROUND_ROBIN_TALLY]);
  if (tallyValidation.error) return tallyValidation;

  // § 2 row 6's participants clause, then its BYE clause (`byeResultRefusal`), and next row 33: a TEAM line is won by a
  // team (`lineWinnerSeatRefusal`)
  const participantRefusal =
    participantsRefusal({
      propagatingExit: params.propagatingExit,
      assignedDrawPositions,
      inContextMatchUp,
      appliedPolicies,
      drawDefinition,
      matchUpStatus,
      winningSide,
      structure,
      matchUp,
    }) ??
    byeResultRefusal({ inContextMatchUp, inContextDrawMatchUps, matchUpTieId, matchUpStatus, winningSide, score }) ??
    lineWinnerSeatRefusal({ ...params, appliedPolicies, inContextDrawMatchUps, matchUpTieId });
  if (participantRefusal) return participantRefusal;

  // a single exit a director records beside a seat nobody holds yet waits for that seat, as
  // a carried or produced exit does. The exiting side is recorded on the matchUp itself; the arrival resolves it.
  const recordedExitSide = recordedPendingExit({ params, inContextMatchUp, matchUpTieId });

  const { qualifierAdvancing, qualifierChanging, removingQualifier } = resolveQualifyingContext({
    inContextMatchUp,
    winningSide,
    matchUp,
    params,
  });

  Object.assign(params, {
    qualifierAdvancing,
    qualifierChanging,
    removingQualifier,
    appliedPolicies,
  });

  if (matchUpTieId) {
    const tieContext = resolveTieMatchUpContext({
      drawDefinition,
      matchUpStatus,
      matchUpTieId,
      matchUpsMap,
      winningSide,
      structure,
      matchUp,
      event,
      score,
    });
    if (tieContext) {
      dualWinningSideChange = tieContext.dualWinningSideChange;
      Object.assign(params, tieContext);
    }
  }

  /**
   * Checked HERE, above every mutation, so the refusal cannot land on a half-changed draw — the
   * property `ERROR_IMPLIES_NO_MUTATION` asserts, and the reason this is not inside
   * `winningSideWithDownstreamDependencies` where an earlier attempt put it.
   */
  // row 22, then row 12: both ask about the loser's path before anything is written
  const preWriteRefusal =
    correctionKindRefusal({
      loserTargetLink: targetData?.targetLinks?.loserTargetLink,
      inContextDrawMatchUps,
      inContextMatchUp,
      matchUp,
      params,
    }) ??
    feedEligibilityRefusal({
      inContextDrawMatchUps,
      drawDefinition,
      matchUpStatus,
      winningSide,
      structure,
      matchUp,
      score,
    }) ??
    lineProjectionRefusal({
      projectsByeWinner: params.projectsByeWinner,
      projectedWinningSide: params.talliedWinningSide,
      autoCalcDisabled: params.autoCalcDisabled,
      projectedScore: params.projectedDualScore,
      dualMatchUp: params.dualMatchUp,
      inContextDrawMatchUps,
      drawDefinition,
      structure,
    }) ??
    qualifierRefusal({ ...params, inContextMatchUp, targetData, winningSide, matchUpTieId });
  if (preWriteRefusal) return preWriteRefusal;

  const downstreamError = checkDownstreamCompatibility({
    matchUpTieId,
    activeDownstream,
    matchUpStatus,
    winningSide,
    matchUp,
  });
  if (downstreamError) return downstreamError;

  const applied = resolveAndApplyOutcome({
    dualWinningSideChange,
    dualClear,
    activeDownstream,
    teamPlan,
    unprojectedExit,
    params: context,
    isTeam,
    stack,
  });
  return recordExitHere(applied, drawDefinition, matchUpId, matchUpStatus, recordedExitSide);
}

/** the director's pending exit, recorded on its exiting side with this matchUp as its own source */
function recordExitHere(
  applied: ResultType,
  drawDefinition: DrawDefinition,
  matchUpId: string,
  matchUpStatus?: MatchUpStatusUnion,
  exitingSideNumber?: number,
): ResultType {
  if (!exitingSideNumber || applied?.error) return applied;
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const stored = matchUpsMap?.drawMatchUps?.find((m) => m.matchUpId === matchUpId);
  const provenance = buildCarriedExitProvenance({
    previousMatchUpStatus: matchUpStatus,
    sourceMatchUpId: matchUpId,
    exitingSideNumber,
    matchUpStatus,
  });
  const entry = provenance?.[exitingSideNumber];
  if (!stored || !entry) return applied;
  // keyed by the feeder that delivered the exiting participant, as every receipt is; a fed seat (FEED_IN) has none and
  // is keyed by its draw position, which stays in this matchUp; a first-round seat has none
  const inContext = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
  const view = inContext.find((m) => m.matchUpId === matchUpId);
  const exitingPosition = view?.sides?.find((side) => side.sideNumber === exitingSideNumber)?.drawPosition;
  const winnerFeeder = inContext.find(
    (m) =>
      m.winnerMatchUpId === matchUpId &&
      m.structureId === view?.structureId &&
      !!exitingPosition &&
      m.drawPositions?.includes(exitingPosition),
  );
  const loserFeeder = winnerFeeder ? undefined : inContext.find((m) => m.loserMatchUpId === matchUpId);
  const feeder = winnerFeeder ?? loserFeeder;
  const fedSeat = !feeder && view?.hasFedDrawPosition && exitingPosition && view.structureId;
  let key = String(exitingSideNumber);
  if (feeder) key = feederReceiptKey(winnerFeeder ? 'winner' : 'loser', feeder.structureId, feeder.matchUpId);
  else if (fedSeat) key = fedSeatReceiptKey(fedSeat, exitingPosition);
  mergeSideExitProvenance({ provenance: { [key]: entry }, matchUp: stored });
  return applied;
}

/** the side a director's single exit names as exiting, when the seat it would award holds nobody yet */
function recordedPendingExit({
  inContextMatchUp,
  matchUpTieId,
  params,
}: {
  inContextMatchUp?: HydratedMatchUp;
  params: SetMatchUpStateArgs;
  matchUpTieId?: string;
}): number | undefined {
  const { matchUpStatus, winningSide, propagatingExit } = params;
  if (propagatingExit || matchUpTieId || !winningSide) return undefined;
  if (matchUpStatus !== WALKOVER && matchUpStatus !== DEFAULTED) return undefined;
  const sides = inContextMatchUp?.sides ?? [];
  const winner = sides.find((side) => side?.sideNumber === winningSide);
  const exiting = sides.find((side) => side?.sideNumber === 3 - winningSide);
  if (winner?.participantId || winner?.qualifier || winner?.bye || !exiting?.participantId) return undefined;
  params.winningSide = undefined;
  params.recordsPendingExit = true;
  return 3 - winningSide;
}

function carriedInto(params: SetMatchUpStateArgs, matchUp: MatchUp): boolean {
  return !params.propagatingExit && isPropagatedExit({ matchUp }) && !isRecordedHere(matchUp);
}

// Refuse to revert a COMPLETED matchUp that carries a *validated* winning score
// back to a live status (IN_PROGRESS / SUSPENDED) when no new outcome is supplied.
// A new winningSide or an applied score is treated as a correction/re-score and is
// allowed. RETIRED/DEFAULTED (irregular endings whose scores do not validate as a
// completed outcome) stay reversible. To reopen a completed match, submit a new
// outcome or clear the result first (removeWinningSide / TO_BE_PLAYED).
function checkCompletedRevertGuard({
  inContextMatchUp,
  drawDefinition,
  matchUpStatus,
  winningSide,
  structure,
  matchUp,
  score,
  event,
}: {
  inContextMatchUp?: HydratedMatchUp;
  matchUpStatus?: MatchUpStatusUnion;
  drawDefinition: DrawDefinition;
  structure?: Structure;
  winningSide?: number;
  matchUp: MatchUp;
  score?: Score;
  event?: Event;
}) {
  if (!matchUpStatus || !REVERT_GUARDED_STATUSES.has(matchUpStatus)) return undefined;
  if (winningSide || checkScoreHasValue({ score })) return undefined;
  if (matchUp?.matchUpStatus !== COMPLETED || !matchUp?.winningSide) return undefined;

  const matchUpFormat = resolveScoringFormat({ matchUp, inContextMatchUp, structure, drawDefinition, event });
  const { validMatchUpOutcome } = analyzeMatchUp({ matchUp, matchUpFormat });
  if (!validMatchUpOutcome) return undefined;

  return decorateResult({
    result: { error: INCOMPATIBLE_MATCHUP_STATUS },
    info: 'Cannot revert a COMPLETED matchUp with a validated winning score to a live status; submit a corrected outcome or clear the result first',
    context: { matchUpStatus, currentMatchUpStatus: matchUp.matchUpStatus },
    stack: 'setMatchUpStatus',
  });
}

// Refuse a submission whose score/winner implies a completed outcome while the
// requested matchUpStatus is a live/paused status (IN_PROGRESS / SUSPENDED). A
// decisive score (one that resolves a winner under the matchUpFormat) or an
// explicit winningSide cannot coexist with "still playing". Excludes TEAM
// matchUps, whose tie score is auto-calculated. Non-decisive in-progress scores
// (e.g. a single set won in a best-of-3) remain valid with IN_PROGRESS.
function checkImpliedCompletionGuard({
  incomingMatchUpFormat,
  inContextMatchUp,
  matchUpStatus,
  winningSide,
  score,
  isTeam,
  matchUp,
  structure,
  drawDefinition,
  event,
}: Pick<SetMatchUpStateArgs, 'matchUpStatus' | 'winningSide' | 'score' | 'drawDefinition' | 'event'> & {
  incomingMatchUpFormat?: string;
  inContextMatchUp?: HydratedMatchUp;
  isTeam: boolean;
  matchUp: MatchUp;
  structure?: Structure;
}) {
  if (isTeam || !matchUpStatus || !REVERT_GUARDED_STATUSES.has(matchUpStatus)) return undefined;
  if (!winningSide && !checkScoreHasValue({ score })) return undefined;

  if (winningSide) {
    return decorateResult({
      result: { error: INCOMPATIBLE_MATCHUP_STATUS },
      info: 'A winningSide implies completion and cannot be set with a live matchUpStatus (IN_PROGRESS / SUSPENDED)',
      context: { matchUpStatus, winningSide },
      stack: 'setMatchUpStatus',
    });
  }

  // The INCOMING format wins here, because what is being analyzed is the INCOMING score — "is this
  // score decisive?" is a question about the format it is being recorded under, not the one the
  // matchUp currently carries. `checkCompletedRevertGuard` deliberately does NOT do this: it
  // analyzes the EXISTING result, which must be judged under the format it was recorded under.
  const matchUpFormat = resolveScoringFormat({
    incoming: incomingMatchUpFormat,
    inContextMatchUp,
    drawDefinition,
    structure,
    matchUp,
    event,
  });
  if (!matchUpFormat) return undefined;

  const { calculatedWinningSide } = analyzeMatchUp({ matchUp: { score, matchUpFormat }, matchUpFormat });
  if (!calculatedWinningSide) return undefined;

  return decorateResult({
    result: { error: INCOMPATIBLE_MATCHUP_STATUS },
    info: 'Score implies a completed outcome and cannot be set with a live matchUpStatus (IN_PROGRESS / SUSPENDED)',
    context: { matchUpStatus, calculatedWinningSide },
    stack: 'setMatchUpStatus',
  });
}

function validateMatchUpStateInputs({
  drawDefinition,
  matchUpStatus,
  winningSide,
}: Pick<SetMatchUpStateArgs, 'drawDefinition' | 'matchUpStatus' | 'winningSide'>) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  if (matchUpStatus && [CANCELLED, INCOMPLETE, ABANDONED, TO_BE_PLAYED].includes(matchUpStatus) && winningSide)
    return { error: INVALID_VALUES, winningSide, matchUpStatus };

  if (![undefined, ...validMatchUpStatuses].includes(matchUpStatus)) {
    return decorateResult({
      result: { error: INVALID_MATCHUP_STATUS },
      info: 'matchUpStatus does not exist',
      stack: 'setMatchUpStatus',
    });
  }

  // A status can exist and still be meaningless here. CHALLENGED describes a fixture a participant
  // created, which only a LADDER produces; setting it in an elimination draw asserts something the
  // draw cannot express. Unscoped statuses — nearly all of them — return undefined and are
  // unaffected. See `matchUpStatusScopes`.
  const scopeViolation = getMatchUpStatusScopeViolation({ drawType: drawDefinition?.drawType, matchUpStatus });
  if (scopeViolation) {
    return decorateResult({
      result: { error: MATCHUP_STATUS_OUT_OF_SCOPE },
      info: scopeViolation,
      stack: 'setMatchUpStatus',
    });
  }

  return undefined;
}

type ChoiceRefusalArgs = Parameters<typeof collectionChoiceOutcomeRefusal>[0];

function resolveMatchUpAndContext({
  tournamentRecord,
  drawDefinition,
  matchUpId,
  event,
  matchUpStatus,
  winningSide,
  matchUpsMap: suppliedMap,
  removeScore,
  outcome,
  score,
}: {
  tournamentRecord?: Tournament;
  removeScore?: boolean;
  outcome?: ChoiceRefusalArgs['outcome'];
  score?: ChoiceRefusalArgs['score'];
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  matchUpId: string;
  event?: Event;
}) {
  const matchUpsMap = suppliedMap ?? getMatchUpsMap({ drawDefinition });
  const { matchUps: inContextDrawMatchUps } = getAllDrawMatchUps({
    tournamentRecord,
    inContext: true,
    drawDefinition,
    matchUpsMap,
    event,
  });

  /**
   * THE DRAW'S EDGES ARE STORED BEFORE ANYTHING IS DECIDED ON THEM.
   *
   * This view used to be taken with `nextMatchUps: true`, on the understanding that it supplied
   * `winnerMatchUpId` / `loserMatchUpId` for a draw stored without them. It supplied them to THIS
   * view only, and the cascade's decisions do not read this view for them: `hasPropagatedExitDownstream`
   * reads the stored matchUps, and `getExitWinningSide`, `getHeldExit` and `getExitArrivalSideNumber`
   * read views taken later, which carry what is stored and nothing else. Measured 2026-10-01 over a
   * hundred matrix cells played on draws with the ids stripped: 14 ended in a different draw with
   * the flag on — the draws were only ever repaired when a cascade happened to place a BYE.
   *
   * So the edges are written, once, here: 0 of the hundred differ. A draw that stores its edges —
   * every draw the factory generates — pays a walk of its structures and no write. The flag also
   * computed `winnerTo`, `loserTo` and `potentialParticipants` for every matchUp, a `positionTargets`
   * each, which nothing a `setMatchUpStatus` reaches reads: 89,071 -> 20,459 calls in the census.
   *
   * THE WRITE PRECEDES VALIDATION, and a refusal takes it back: a refused call does not store a draw's
   * missing edges, and v1 no longer does so. What this write touches is held
   * before it (`holdGoesTo`, in `setMatchUpState` and `setMatchUpStatus`) and written back on any error
   * the call returns, so a refused call leaves the record as it was, edges included. A call that
   * succeeds keeps them: they are derived from the draw's own links, are what it would have stored had
   * the factory generated it, and are written once.
   */
  const goesTo = inContextDrawMatchUps && ensureGoesTo({ inContextDrawMatchUps, drawDefinition, matchUpsMap });
  if (goesTo?.error) return goesTo;

  const matchUp = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  const inContextMatchUp = inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);

  // both views are of the one draw, so a matchUp stored there is in its hydrated view too
  if (!matchUp || !inContextDrawMatchUps || !inContextMatchUp) return { error: MATCHUP_NOT_FOUND };

  // A tie-scoped status needs the matchUp, so it is checked here rather than with the drawType scope above: DEAD_RUBBER
  // belongs to a rubber of a team tie or to a DOUBLE_ELIMINATION Decider (outcome-pipeline.md § 2 row 7).
  const tieScopeViolation = getMatchUpStatusScopeViolation({
    isDeciderMatchUp: isDeciderStructure({ drawDefinition, structureId: inContextMatchUp?.structureId }),
    isTieMatchUp: !!matchUp.collectionId,
    matchUpStatus,
  });
  if (tieScopeViolation) return { error: MATCHUP_STATUS_OUT_OF_SCOPE, info: tieScopeViolation };

  // an unresolved captain's choice refuses here, reading the call's own map rather than building another
  const choice = collectionChoiceOutcomeRefusal({
    drawDefinition,
    matchUpStatus,
    removeScore,
    winningSide,
    matchUpsMap,
    outcome,
    matchUp,
    event,
    score,
  });
  if (choice?.error) return { error: choice.error, info: choice.info, context: choice.context };

  if ((matchUp.winningSide || winningSide) && matchUpStatus === BYE) {
    return {
      info: 'Cannot have Bye with winningSide',
      error: INCOMPATIBLE_MATCHUP_STATUS,
      context: { matchUpStatus },
    };
  }

  const structureId = inContextMatchUp.structureId;
  const { structure } = findStructure({ drawDefinition, structureId });
  // the hydrated matchUp names the structure it was read from: one the draw does not hold is not a draw this call reads
  if (!structure) return { error: STRUCTURE_NOT_FOUND };
  const isTeam = isMatchUpEventType(TEAM)(matchUp.matchUpType);
  const assignedDrawPositions = inContextMatchUp.drawPositions?.filter(Boolean);
  const matchUpTieId = inContextMatchUp.matchUpTieId;

  return {
    inContextDrawMatchUps,
    assignedDrawPositions,
    inContextMatchUp,
    matchUpTieId,
    matchUpsMap,
    structure,
    matchUp,
    isTeam,
  };
}

/**
 * The matchUp's targets and what depends on it. The cascade converging two exits asks only whether somebody PLAYED
 * downstream (see `getTargetsDownstream`).
 */
function downstreamOf({
  inContextDrawMatchUps,
  propagatingExit,
  drawDefinition,
  matchUpStatus,
  matchUpId,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  propagatingExit?: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  matchUpId: string;
}) {
  const convergence = !!propagatingExit && isDoubleExit(matchUpStatus);
  const targets = getTargetsDownstream({ convergence, matchUpId, inContextDrawMatchUps, drawDefinition });
  // A malformed link ANYWHERE in the draw is the answer, not only one this matchUp's targets or its downstream walk
  // reach: the cascade can direct a participant into any structure a link reaches, so a narrower check left the error to
  // be met after the cascade had written. With none, nothing past here can meet one (see `getMalformedRoundLink`).
  const malformed = !targets.error && getMalformedRoundLink(drawDefinition);
  return malformed ? { ...malformed, targetData: undefined, activeDownstream: undefined } : targets;
}

function checkDownstreamCompatibility({
  matchUpTieId,
  activeDownstream,
  matchUpStatus,
  winningSide,
  matchUp,
}: Pick<SetMatchUpStateArgs, 'matchUpTieId' | 'matchUpStatus' | 'winningSide'> & {
  activeDownstream?: boolean;
  matchUp: MatchUp;
}) {
  const directingMatchUpStatus = isDirectingMatchUpStatus({ matchUpStatus });

  if (!matchUpTieId) {
    if (
      activeDownstream &&
      !winningSide &&
      ((matchUpStatus && isNonDirectingMatchUpStatus({ matchUpStatus })) ||
        (matchUpStatus && [DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(matchUpStatus)))
    ) {
      return {
        error: INCOMPATIBLE_MATCHUP_STATUS,
        activeDownstream,
        winningSide,
      };
    }

    if (winningSide && winningSide === matchUp.winningSide && matchUpStatus && !directingMatchUpStatus) {
      return {
        info: 'winningSide must include directing matchUpStatus',
        context: { directingMatchUpStatus, matchUpStatus },
        error: INCOMPATIBLE_MATCHUP_STATUS,
      };
    }
  }

  return undefined;
}

function resolveAndApplyOutcome({
  dualWinningSideChange,
  activeDownstream,
  dualClear,
  teamPlan,
  unprojectedExit,
  params,
  isTeam,
  stack,
}: {
  /** a TEAM dual's exit entered with a winner by a call that turns auto-calc on, the lines projecting none */
  unprojectedExit?: boolean;
  dualWinningSideChange?: boolean;
  teamPlan?: TeamPlan;
  activeDownstream?: boolean;
  /** a clear of a TEAM dual itself: its lines lose their results with it (`clearsTheDual`) */
  dualClear?: boolean;
  isTeam: boolean;
  stack: string;
  /** the call's parameters as the writers below take them (`swapWinnerLoser`, `noDownstreamDependencies`) */
  params: OutcomeContext;
}) {
  const {
    allowChangePropagation,
    tournamentRecords,
    tournamentRecord,
    drawDefinition,
    winningSide,
    matchUpId,
    matchUpTieId,
    matchUp,
  } = params;
  // read before the dual's own writes below: a result entered on it replaces the time its lines gave it
  const heldOwnBefore = dualHeldOwnResult(matchUp);

  // VALIDATE the schedule here; APPLY it below, once the outcome has been accepted.
  //
  // This used to apply it outright, above the dispatch that can refuse — so a rejected outcome left
  // the scheduled date, time and court order behind. Moving the apply down on its own would have
  // inverted the defect (an error over an outcome that had already landed), because the apply path
  // interleaves validate-and-write per attribute. `scheduleRefusal` runs every refusal and writes
  // nothing to this draw (the write's own refusals are met on a copy), so both orderings are safe.
  const { schedule } = params;
  const scheduleCheck = outcomeScheduleRefusal(params, stack);
  if (scheduleCheck) return scheduleCheck;

  const unplaceable = missingDrawPositionsRefusal({ params, activeDownstream: !!activeDownstream });
  if (unplaceable) return unplaceable;

  // a winner or a loser whose seat is held by somebody else: `directParticipants` met it after writing the result
  const held = heldSeatRefusal({ params, activeDownstream: !!activeDownstream });
  if (held) return decorateResult({ result: { error: held.error }, context: held.context, stack });

  // § 2 row 24's removal clause: `removeDirectedParticipants` refuses a score with no winner on a matchUp (a line's
  // dual) holding no drawPositions. A first entry (nothing holds a winner there) reaches it after the dual's writes
  // below, which left `sides` on an unfed dual under the error (measured 2026-11-01, TEAM SINGLE_ELIMINATION 4, the
  // final's bare score). Asked here, with what that function reads, so the error leaves the record unchanged.
  if (removesDirected(params) && removalMissingDrawPositions(params))
    return decorateResult({ result: { error: MISSING_DRAW_POSITIONS }, stack });

  // § 2 row 6's fallthrough clause on a TEAM dual: a status no route accepts as named (an exit with no winner, which an
  // exit entered with one becomes when the call turns auto-calc on and the lines project none). It was refused by
  // `attemptToSetMatchUpStatus` after the dual's writes below, which left its sides and line-ups under the error
  // (item 3). Asked here, with what the dispatch reads, so the error leaves the record unchanged.
  if (teamPlan && refusedAtTheStatusRoute(params, !!activeDownstream))
    return decorateResult({
      result: { error: INVALID_MATCHUP_STATUS },
      info: 'matchUpStatus: ' + params.matchUpStatus,
      stack,
    });

  // § 2 row 6 on a TEAM dual: a single exit entered with a winner by a call that turns
  // auto-calc on, where the lines project no winner. The call's winner is replaced by the projected one, none, and
  // the exit was written with no winner (a fresh dual, or a decided one whose exit carries: left undecided under an
  // exit status, its winner taken back out of the next dual) or beside the winner the dual already held (a decided
  // dual, no carry). Refused before anything is written. A dual scored by hand is not projected: a call that disables
  // auto-calc, or names neither flag on a dual already so flagged, keeps the winner it names. Lines that project a
  // winner decide it: the exit is written with the projected winner.
  if (teamPlan && unprojectedExit)
    return decorateResult({
      result: { error: INVALID_MATCHUP_STATUS },
      info: 'matchUpStatus: ' + params.matchUpStatus,
      stack,
    });

  // § 2 rows 13, 14 and 15 on a TEAM dual: a result its played-on downstream does not allow (another winner, or no
  // action the dispatch accepts). They were refused by the dispatch below, after the dual's writes, which left the dual
  // stamped and announced under the error (measured 2026-11-18, TEAM SINGLE_ELIMINATION 4: a dual decided by its own
  // call, its winner played on, given the other winner). Asked here, as the dispatch asks, so the error leaves the
  // record unchanged.
  if (teamPlan) {
    const refusal = downstreamRefusal(params, !!activeDownstream) ?? teamPlan.refusal;
    if (refusal) return decorateResult({ result: refusal, stack });
  }

  // the TEAM dual's auto-calc and lineUps, now that nothing before the outcome's own writes can refuse
  teamPlan?.apply();

  // A CLEAR OF A DUAL CLEARS ITS LINES, in the same write and before the dual's own: a dual cleared beside decided
  // lines read as never played, so its source duals could be reset and its teams taken out, leaving those lines
  // decided with nobody on them. A BYE dual has no result to clear (`clearsABye`), and its lines hold none.
  if (dualClear && matchUp.matchUpStatus !== BYE)
    clearDualLineResults({ context: stack, tournamentRecord, drawDefinition, dual: matchUp, event: params.event });

  if (
    allowChangePropagation &&
    !isTeam &&
    !dualWinningSideChange &&
    isBracketWinnerSwap(matchUp, winningSide, matchUpTieId)
  ) {
    return swapWinnerLoser(params);
  }

  const matchUpWinner = (winningSide && !matchUpTieId) || params.projectedWinningSide;
  const directingMatchUpStatus = isDirectingMatchUpStatus({ matchUpStatus: params.matchUpStatus });

  pushGlobalLog({
    activeDownstream,
    matchUpWinner,
    method: stack,
    winningSide,
  });

  /**
   * A matchUp that has never SENT anything downstream cannot invalidate anything downstream, so a
   * FIRST entry is always permitted and must take the propagating branch.
   *
   * The dispatch was on `activeDownstream` alone, which conflated "has active downstream
   * dependencies" with "may not be decided at all": a `TO_BE_PLAYED` Main matchUp sitting above a
   * played consolation was refused `CANNOT_CHANGE_WINNING_SIDE` — naming a field it did not have.
   * Routing it to `applyMatchUpValues` instead is not the fix either; that writes the result
   * WITHOUT propagating it, which silently stops the winner advancing (27 `exitPropagationMatrix`
   * FMLC cells).
   *
   * The two shapes that propagate are a `winningSide` (the winner advances) and a double exit (the
   * produced exits are carried onward). Anything else has sent nothing.
   */
  const hasPropagated = !!matchUp.winningSide || isDoubleExit(matchUp.matchUpStatus);

  const lineRefusal = lineDualRefusal(params, !!activeDownstream, winningSide, matchUp, stack);
  if (lineRefusal) return lineRefusal;

  let result;
  // A BYE has no result to clear: the call leaves it the BYE it is, and still applies its schedule (`clearsABye`)
  if (
    clearsABye({
      dualMatchUpStatus: dualStatus(params),
      storedMatchUpStatus: matchUp?.matchUpStatus,
      matchUpStatus: params.matchUpStatus,
      score: params.score,
      winningSide,
    })
  ) {
    result = { ...SUCCESS };
  } else if (isUndirectedDrawnOutcome(params, !!activeDownstream)) {
    result = applyMatchUpValues(params);
  } else if (!activeDownstream || !hasPropagated) {
    result = noDownstreamDependencies(params);
  } else if (matchUpWinner) {
    result = winningSideWithDownstreamDependencies(params);
  } else if (directingMatchUpStatus || params.autoCalcDisabled) {
    result = applyMatchUpValues(params);
  } else {
    result = { error: NO_VALID_ACTIONS };
  }

  // The schedule is applied only once the outcome has been accepted, and its refusals were already
  // raised above by `scheduleRefusal` — so this cannot be the step that errors over a draw
  // this call has just changed. Ordered before `applyScoredTime` so `scoredTime` is stamped onto
  // the schedule this call wrote rather than the one it replaced.
  if (!result?.error && schedule && tournamentRecord) {
    const scheduleResult = addMatchUpScheduleItems({
      disableNotice: true,
      tournamentRecords,
      tournamentRecord,
      drawDefinition,
      matchUpId,
      schedule,
    });
    if (scheduleResult.error) return decorateResult({ result: scheduleResult, stack });
  }

  if (!result?.error) applyScoredTimes(params, heldOwnBefore);

  return decorateResult({ result, stack });
}

/**
 * The written matchUp's time, and its dual's: a dual decided by its lines follows its last line's time, written with
 * the dual rather than after the call settles, as v2 writes it. A result entered on a dual itself is stamped with the
 * time of the call (`entersOwnDualResult`), as v2 writes it.
 */
function applyScoredTimes({ matchUp, matchUpTieId, matchUpsMap }: OutcomeContext, heldOwnBefore: boolean): void {
  if (entersOwnDualResult(matchUp, heldOwnBefore) && matchUp.schedule) delete matchUp.schedule.scoredTime;
  applyScoredTime(matchUp);
  const dual = matchUpTieId ? matchUpsMap?.drawMatchUps.find((m: MatchUp) => m.matchUpId === matchUpTieId) : undefined;
  if (dual?.schedule?.scoredTime) applyScoredTime(dual, 'retain');
}

/** the schedule an outcome carries, refused before anything is written (`scheduleRefusal`) */
function outcomeScheduleRefusal(params: OutcomeContext, stack: string) {
  const { tournamentRecords, tournamentRecord, drawDefinition, matchUpId, schedule } = params;
  if (!schedule) return undefined;
  // a schedule is written to a tournament's matchUp: `setMatchUpStatus`, its only sender, always holds the record
  if (!tournamentRecord) return decorateResult({ result: { error: MISSING_TOURNAMENT_RECORD }, stack });
  const check = scheduleRefusal({ tournamentRecords, tournamentRecord, drawDefinition, matchUpId, schedule });
  return check?.error ? check : undefined;
}

/** a line's call: the status its dual holds (a line of a BYE dual is cleared as the BYE is, `clearsABye`) */
function dualStatus({ matchUpTieId, matchUpsMap }: OutcomeContext) {
  if (!matchUpTieId) return undefined;
  return matchUpsMap?.drawMatchUps.find((candidate) => candidate.matchUpId === matchUpTieId)?.matchUpStatus;
}

/** the dispatch below takes the call to `noDownstreamDependencies`, whose status route refuses it (`refusesStatusRoute`) */
function refusedAtTheStatusRoute(params: OutcomeContext, activeDownstream: boolean): boolean {
  const { matchUp, matchUpStatus, winningSide, score } = params;
  // a TEAM dual's exit beside an unreached seat lands pending, as a singles matchUp's does (`recordedPendingExit`)
  if (params.recordsPendingExit) return false;
  if (
    clearsABye({
      dualMatchUpStatus: dualStatus(params),
      storedMatchUpStatus: matchUp?.matchUpStatus,
      matchUpStatus,
      score,
      winningSide,
    })
  )
    return false;
  if (isUndirectedDrawnOutcome(params, activeDownstream)) return false;
  const hasPropagated = !!matchUp.winningSide || isDoubleExit(matchUp.matchUpStatus);
  // a double exit asked to become a single one is unwound first (`removeDoubleExit`): not asked here
  if ((activeDownstream && hasPropagated) || isDoubleExit(matchUp.matchUpStatus)) return false;
  return refusesStatusRoute(params);
}

/**
 * What the dispatch in `resolveAndApplyOutcome` refuses for the matchUp's played-on downstream, read as it reads it and
 * writing nothing: a winner other than the one that stands (`winningSideWithDownstreamDependencies`: § 2 rows 13 and
 * 14), or neither a winner nor a directing status (row 15). Undefined where the dispatch writes.
 */
function downstreamRefusal(params: OutcomeContext, activeDownstream: boolean) {
  const { matchUp, matchUpStatus, winningSide, score } = params;
  if (
    clearsABye({
      dualMatchUpStatus: dualStatus(params),
      storedMatchUpStatus: matchUp?.matchUpStatus,
      matchUpStatus,
      score,
      winningSide,
    })
  )
    return undefined;
  if (isUndirectedDrawnOutcome(params, activeDownstream)) return undefined;
  const hasPropagated = !!matchUp.winningSide || isDoubleExit(matchUp.matchUpStatus);
  if (!activeDownstream || !hasPropagated) return undefined;
  const matchUpWinner = (winningSide && !params.matchUpTieId) || params.projectedWinningSide;
  if (matchUpWinner) return changedWinnerRefusal(params);
  if (isDirectingMatchUpStatus({ matchUpStatus }) || params.autoCalcDisabled) return undefined;
  return { error: NO_VALID_ACTIONS };
}

/**
 * A CLEAR OF A TEAM DUAL ITSELF: the dual's own call (not a line's), naming `TO_BE_PLAYED` with no winner and no score
 * with value, and not turning auto-calc on (that call resumes the tally from the lines, `enableAutoCalc`). Its lines
 * lose their results with the dual's (`clearDualLineResults`), whether the dual is tallied from them or scored by hand.
 */
function clearsTheDual({
  enableAutoCalc,
  matchUpStatus,
  matchUpTieId,
  winningSide,
  isTeam,
  score,
}: Pick<SetMatchUpStateArgs, 'enableAutoCalc' | 'matchUpStatus' | 'winningSide' | 'score'> & {
  matchUpTieId?: string;
  isTeam: boolean;
}): boolean {
  return (
    isTeam &&
    !matchUpTieId &&
    !enableAutoCalc &&
    matchUpStatus === TO_BE_PLAYED &&
    !winningSide &&
    !checkScoreHasValue({ score })
  );
}

/**
 * A TEAM dual's auto-calc, DECIDED here and WRITTEN by the returned `apply`.
 *
 * The decision (the projected winningSide, and the refusal to change it under active downstream) reads only the draw.
 * The writes (the `disableAutoCalc` flag, the sides' lineUps) used to be made here, above every refusal that follows
 * them in `writeMatchUpState`, so a TEAM call refused there (`AWAITING_RESULT`, a participant check, a schedule) had
 * already written them (an error leaves the record unchanged, and no mutation relies on rollback).
 * Nothing between reads them, so `apply` is called once every refusal before the outcome's own writes has been asked.
 */
function handleTeamAutoCalc({
  tournamentRecord,
  inContextMatchUp,
  activeDownstream,
  disableAutoCalc,
  enableAutoCalc,
  drawDefinition,
  winningSide,
  matchUpsMap,
  structure,
  matchUp,
  params,
  event,
}: Pick<
  SetMatchUpStateArgs,
  'tournamentRecord' | 'disableAutoCalc' | 'enableAutoCalc' | 'drawDefinition' | 'winningSide' | 'event'
> & {
  inContextMatchUp?: HydratedMatchUp;
  activeDownstream?: boolean;
  matchUpsMap: MatchUpsMap;
  structure?: Structure;
  matchUp: MatchUp;
  params: SetMatchUpStateArgs;
}) {
  let dualWinningSideChange;
  let unprojectedExit = false;
  let missingTeams: boolean | undefined;
  let autoCalcValue: true | undefined;
  let unscored = false;

  // A score without sets (a record of how a level tie was decided, or the strings alone) keeps the dual's aggregate
  if (!enableAutoCalc && isPartialDualScore(params.score)) {
    Object.assign(params, { score: { ...matchUp.score, ...params.score } });
  }
  // a winner on a level tie records how it was decided; `setMatchUpStatus` asks first, this is for direct callers
  const levelDual = levelDualDecisionRefusal({
    matchUpStatus: params.matchUpStatus,
    score: params.score,
    dual: matchUp,
    drawDefinition,
    enableAutoCalc,
    matchUpsMap,
    winningSide,
    event,
  });
  if (levelDual) return levelDual;

  if (disableAutoCalc) {
    autoCalcValue = true;
  } else if (enableAutoCalc) {
    const existingDualMatchUpWinningSide = matchUp.winningSide;

    const projection = projectTeamOutcome(
      { drawDefinition, matchUpsMap, structure, matchUp, event } as Parameters<typeof projectTeamOutcome>[0],
      params,
    );

    const { projectedWinningSide, score } = projection;
    missingTeams = projection.missingTeams;
    unscored = !!projection.unscored;
    dualWinningSideChange = projectedWinningSide !== existingDualMatchUpWinningSide;

    // if activeDownStream and dualWinningSideChange then disallow removal of autoCalc
    if (activeDownstream && dualWinningSideChange) {
      return decorateResult({
        stack: 'winningSideWithDownstreamDependencies',
        result: { error: CANNOT_CHANGE_WINNING_SIDE },
        context: { winningSide, matchUp },
      });
    }

    // an exit entered with a winner where the lines project none: the call's winner is replaced by the projected one,
    // so the exit would be written with no winner, or beside a winner it does not name (`unprojectedExit`)
    unprojectedExit = isExit(params.matchUpStatus) && !!winningSide && !projectedWinningSide;

    // setting these parameters will enable noDownStreamDependencies to attemptToSetWinningSide
    Object.assign(params, {
      winningSide: projectedWinningSide,
      dualWinningSideChange,
      projectedWinningSide,
      score,
    });
  }

  const apply = () => {
    if (disableAutoCalc || enableAutoCalc) {
      setFirstClassOrExtension({
        element: matchUp,
        attribute: 'disableAutoCalc',
        name: DISABLE_AUTO_CALC,
        value: autoCalcValue,
      });
    }
    // lines holding no result give the dual no score: the score it held (a hand-entered one, or a blank) is removed
    if (unscored) delete matchUp.score;
    ensureSideLineUps({
      tournamentId: tournamentRecord?.tournamentId,
      inContextDualMatchUp: inContextMatchUp,
      eventId: event?.eventId,
      dualMatchUp: matchUp,
      drawDefinition,
      event,
    });
  };

  const refusal = missingTeams ? { error: MISSING_ASSIGNMENTS } : undefined;
  return { dualWinningSideChange, unprojectedExit, refusal, apply };
}

function resolveQualifyingContext({
  inContextMatchUp,
  winningSide,
  matchUp,
  params,
}: {
  inContextMatchUp?: HydratedMatchUp;
  winningSide?: number;
  matchUp: MatchUp;
  params: SetMatchUpStateArgs;
}) {
  const qualifyingMatch = inContextMatchUp?.stage === QUALIFYING && inContextMatchUp.finishingRound === 1;
  const qualifierAdvancing = qualifyingMatch && !!winningSide;
  // A score on the call does not keep the qualifier's win: a status that keeps a score (IN_PROGRESS, SUSPENDED, ...)
  // never reaches `removeQualifier`, and any other status clears the score with the winner, and the qualifier's seat in
  // MAIN with it. So the call's score is not asked.
  const removingQualifier =
    qualifyingMatch && // oop
    !!matchUp.winningSide &&
    !winningSide && // function calls last
    (!params.matchUpStatus ||
      (params.matchUpStatus &&
        isNonDirectingMatchUpStatus({
          matchUpStatus: params.matchUpStatus,
        })));
  const qualifierChanging =
    qualifierAdvancing && // oop
    winningSide !== matchUp.winningSide &&
    !!matchUp.winningSide;

  return { qualifierAdvancing, qualifierChanging, removingQualifier };
}

function resolveTieMatchUpContext({
  drawDefinition,
  matchUpStatus,
  matchUpTieId,
  matchUpsMap,
  winningSide,
  structure,
  matchUp,
  event,
  score,
}: Pick<SetMatchUpStateArgs, 'drawDefinition' | 'matchUpStatus' | 'winningSide' | 'event' | 'score'> & {
  matchUpTieId: string;
  matchUpsMap: MatchUpsMap;
  structure?: Structure;
  matchUp: MatchUp;
}) {
  const { matchUp: dualMatchUp } = findDrawMatchUp({
    matchUpId: matchUpTieId,
    inContext: true,
    drawDefinition,
    matchUpsMap,
    event,
  });
  if (!dualMatchUp) return undefined;

  const tieFormat = resolveTieFormat({
    matchUp: dualMatchUp,
    drawDefinition,
    structure,
    event,
  })?.tieFormat;

  const { projectedWinningSide, projectedScore, projectsByeWinner } = getProjectedDualWinningSide({
    drawDefinition,
    matchUpStatus,
    dualMatchUp,
    matchUpsMap,
    winningSide,
    tieFormat,
    structure,
    matchUp,
    event,
    score,
  });

  // first-class (NATIVE) with fallback to the legacy `_disableAutoCalc` hydrated alias (LEGACY)
  const autoCalcDisabled = dualMatchUp.disableAutoCalc ?? (dualMatchUp._disableAutoCalc as boolean | undefined);
  // a dual decided by its own exit or call keeps its winner while its lines project none: that winner is the projected
  // one, so nothing downstream reads the line as taking it away (class 4)
  const { keepsDecision: keepsDualDecision, lineDecided: dualLineDecided } = dualKeepsOwnDecision({
    projectedWinningSide,
    autoCalcDisabled,
    drawDefinition,
    dualMatchUp,
    matchUpsMap,
    tieFormat,
    structure,
    event,
  });

  const existingDualMatchUpWinningSide = dualMatchUp.winningSide;
  const keptWinningSide = keepsDualDecision ? existingDualMatchUpWinningSide : projectedWinningSide;
  const dualWinningSideChange = keptWinningSide !== existingDualMatchUpWinningSide;

  return {
    projectedWinningSide: keptWinningSide,
    // the tally's own projection, as the line's feed-eligibility question reads it (row 12)
    projectsByeWinner: !autoCalcDisabled && projectsByeWinner,
    talliedWinningSide: projectedWinningSide,
    projectedDualScore: projectedScore,
    isCollectionMatchUp: true,
    dualWinningSideChange,
    keepsDualDecision,
    dualLineDecided,
    autoCalcDisabled,
    matchUpTieId,
    dualMatchUp,
    tieFormat,
  };
}

/**
 * A LINE OF A DUAL THAT HOLDS A DOUBLE EXIT, WITH THE DUAL'S DOWNSTREAM ACTIVE, IS REFUSED — as a
 * direct re-score of that dual is.
 *
 * `hasPropagated` reads the LINE, which has sent nothing, so every line took the no-downstream
 * branch however active the dual's downstream was. Scoring it then recomputed the dual out of its
 * double exit, and the unwind that follows (`unwindDualDoubleExit`) would take back a produced
 * walkover whose winner has already PLAYED the next round — measured 2026-10-01 on a TEAM
 * SINGLE_ELIMINATION 8: the final, COMPLETED 2-0, reset to TO_BE_PLAYED with one team left in it.
 * The dual's own re-score is refused in exactly this state by `winningSideWithDownstreamDependencies`;
 * its lines get the same answer.
 */
function lineDualRefusal(
  params: OutcomeContext,
  activeDownstream: boolean,
  winningSide?: number,
  matchUp?: MatchUp,
  stack?: string,
) {
  if (params.isCollectionMatchUp && isDoubleExit(params.dualMatchUp?.matchUpStatus) && activeDownstream) {
    return decorateResult({
      result: { error: CANNOT_CHANGE_OUTCOME },
      info: 'the dual holds a double exit whose produced result has been played on',
      context: { dualMatchUpId: params.dualMatchUp!.matchUpId, dualMatchUpStatus: params.dualMatchUp!.matchUpStatus },
      stack,
    });
  }
  return lineTakesDualWinnerRefusal(params, activeDownstream, winningSide, matchUp);
}

/**
 * § 2 row 14 (and line-decided duals): a TEAM line whose tally would take away the winner its
 * lines gave the dual, sent on to a played-on downstream. Asked of the dual before anything is written, whether or not
 * the line itself has propagated
 */
function lineTakesDualWinnerRefusal(
  params: OutcomeContext,
  activeDownstream: boolean,
  winningSide?: number,
  matchUp?: MatchUp,
) {
  const refused = lineTakesPlayedOnDualWinner({
    dualWinningSide: params.isCollectionMatchUp ? params.dualMatchUp?.winningSide : undefined,
    autoCalcDisabled: params.autoCalcDisabled && params.disableAutoCalc !== false,
    projectedWinningSide: params.projectedWinningSide,
    isLine: params.isCollectionMatchUp,
    declaredWinnerPlayedOn:
      !params.dualLineDecided &&
      declaredWinnerPlayedOn(
        params.dualMatchUp?.winningSide,
        params.projectedWinningSide,
        activeDownstream,
        params.targetData,
        params.drawDefinition,
        params.inContextDrawMatchUps,
      ),
    lineDecided: params.dualLineDecided,
    activeDownstream,
  });
  if (!refused) return undefined;
  return decorateResult({
    stack: 'winningSideWithDownstreamDependencies',
    result: { error: CANNOT_CHANGE_WINNING_SIDE },
    info: "the line would take away its dual's winner, whose downstream has been played on",
    context: { winningSide, matchUp },
  });
}

/** rows 13 and 14: a winner named beneath a played-on downstream that is not the winner standing there */
function changedWinnerRefusal(params: OutcomeContext) {
  const { matchUp, winningSide, matchUpTieId, dualWinningSideChange, autoCalcDisabled } = params;
  // A LINE WHOSE OWN WINNER STANDS CAN STILL CHANGE ITS DUAL'S: a dual decided by its own call holds a winner its lines
  // need not project, and a line entered again (its winner unchanged, a score or an exit relabelled) tallies the dual
  // afresh. Where the dual's winner has been played on that is a changed winner, refused as one; it was written, the
  // dual handed to the other side with its first winner left standing in the next dual (2026-11-19, walk seed 13). A
  // dual scored by hand is not tallied, so its lines change nothing there.
  const dualChanges = !!matchUpTieId && !!dualWinningSideChange && !autoCalcDisabled;
  if ((winningSide === matchUp.winningSide && !dualChanges) || (matchUpTieId && !dualWinningSideChange))
    return undefined;
  // A double exit has no `winningSide` to change — it is the OUTCOME being changed, and naming
  // the missing field would contradict what the TD is looking at.
  const error = matchUp.winningSide ? CANNOT_CHANGE_WINNING_SIDE : CANNOT_CHANGE_OUTCOME;
  return decorateResult({
    stack: 'winningSideWithDownstreamDependencies',
    result: { error },
    context: { winningSide, matchUp },
  });
}

function winningSideWithDownstreamDependencies(params: OutcomeContext) {
  const { matchUp, winningSide } = params;
  const refusal = changedWinnerRefusal(params);
  if (!refusal) {
    const relabel = !!winningSide && winningSide === matchUp.winningSide && !params.isCollectionMatchUp;
    const result = applyMatchUpValues(params);
    if (result.error || !relabel) return result;
    refreshArrivals(params);
    // a RELABEL with the winner already played on: nothing here directs the loser, so the exit it now
    // carries (or no longer carries) is settled on its own
    const relabelled = relabelWithoutDirection({
      matchUpId: params.matchUpId ?? matchUp.matchUpId,
      ...(params as Partial<Pick<OutcomeContext, 'matchUpId'>> & Omit<OutcomeContext, 'matchUpId'>),
    });
    if (relabelled.error) return relabelled;
    const { context } = relabelled;
    return context ? { ...result, context: { ...((result as any).context ?? {}), ...context } } : result;
  }
  return refusal;
}

function applyMatchUpValues(params: OutcomeContext) {
  const { tournamentRecord, matchUp, event } = params;
  const combinedPointCorrection =
    !!parse(resolveScoringFormat({ ...params, incoming: params.matchUpFormat }) ?? '')?.setFormat?.combinedPointTotal &&
    !!params.score &&
    !params.winningSide;
  const removeWinningSide =
    combinedPointCorrection ||
    (params.isCollectionMatchUp &&
      matchUp.winningSide &&
      !params.winningSide &&
      !checkScoreHasValue({ score: params.score }));
  const newMatchUpStatus = params.isCollectionMatchUp
    ? params.matchUpStatus || (removeWinningSide && TO_BE_PLAYED) || (params.winningSide && COMPLETED) || INCOMPLETE
    : params.matchUpStatus || COMPLETED;
  const removeScore =
    params.removeScore ||
    ([CANCELLED, WALKOVER].includes(newMatchUpStatus) && ![INCOMPLETE, ABANDONED].includes(newMatchUpStatus));

  const result = modifyMatchUpScore({
    ...params,
    matchUpStatus: newMatchUpStatus,
    removeWinningSide,
    context: 'sms',
    removeScore,
  } as Parameters<typeof modifyMatchUpScore>[0]);
  if (result.error) return result;

  // recalculate dualMatchUp score if isCollectionMatchUp
  if (params.isCollectionMatchUp) {
    const { matchUpTieId, drawDefinition, matchUpsMap } = params;
    const tieMatchUpResult = updateTieMatchUpScore({
      keepsDecision: params.keepsDualDecision,
      appliedPolicies: params.appliedPolicies,
      matchUpId: matchUpTieId,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });

    if (tieMatchUpResult.error) return tieMatchUpResult;
    Object.assign(result, { tieMatchUpResult });
  }

  return result;
}

function checkParticipants({
  assignedDrawPositions,
  inContextMatchUp,
  appliedPolicies,
  propagatingExit,
  drawDefinition,
  matchUpStatus,
  winningSide,
  structure,
  matchUp,
}: Pick<
  SetMatchUpStateArgs,
  'appliedPolicies' | 'propagatingExit' | 'drawDefinition' | 'matchUpStatus' | 'winningSide'
> & { assignedDrawPositions?: number[]; inContextMatchUp?: HydratedMatchUp; structure?: Structure; matchUp: MatchUp }) {
  if (appliedPolicies?.[POLICY_TYPE_SCORING]?.requireParticipantsForScoring === false) return { ...SUCCESS };

  const participantsCount = inContextMatchUp?.sides?.map((side) => side.participantId).filter(Boolean).length;

  // The real assignments, for `exitAwardable` (to tell an unfilled feed slot from a seat that is claimed and vacant)
  // and for the participants clause itself, which asks them of a TEAM dual too (`assignedSeatsHeld`).
  const allAssignments = getPositionAssignments({
    structureId: structure?.structureId,
    drawDefinition,
  }).positionAssignments;

  const requiredParticipants =
    (participantsCount && participantsCount === 2) ||
    // matchUp may be doubles or singles but if it is a tieMatchUp in a TEAM event and is adHoc and has a single participant
    (matchUp.collectionId && isAdHoc({ structure }) && participantsCount && participantsCount >= 1) ||
    assignedSeatsHeld({ assignedDrawPositions, positionAssignments: allAssignments, matchUp });
  if (
    matchUpStatus &&
    // A single WALKOVER or DEFAULTED can stand with ONE participant present: carried there by the cascade,
    // or RECORDED by the director before the second opponent arrives — the present participant is ill,
    // injured or defaulted for conduct between matches, and whoever arrives takes the walkover.
    // `propagateExitStatus` has nothing to do with this ability; this waiver used to require the flag,
    // so the same entry was refused under any policy that left it off.
    //
    // DOUBLE_DEFAULT was missing from this list while DOUBLE_WALKOVER was present, so a
    // single-participant propagated DOUBLE_DEFAULT fell through to the participants-required
    // validation and was refused. Measured: reachable, 1 occurrence over the 600-seed sweep window.
    [WALKOVER, DEFAULTED, DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(matchUpStatus) &&
    participantsCount === 1 &&
    // WHO the single exit is awarded to, and it is not a formality — this, not a request flag, is the
    // guard. The waiver once tested `propagateExitStatus` alone, so a TD entering `{ matchUpStatus:
    // WALKOVER, winningSide: <the empty side> }` on a half-filled FIRST_MATCH_LOSER_CONSOLATION matchUp
    // whose empty seat was a PHANTOM (claimed, holding nobody) recorded a walkover won by nobody
    // (measured 2026-09-13). A DIRECT entry is waived only when the side it awards the exit to is not a
    // phantom, not the participant already there, and not a BYE — see exitAwardable. The cascade
    // genuinely needs the empty side to win (`progressExitStatus` RULE 2) and identifies itself with
    // `propagatingExit`.
    (propagatingExit ||
      !winningSide ||
      exitAwardable({ positionAssignments: allAssignments, inContextMatchUp, winningSide, matchUp })) &&
    // A DOUBLE exit is two exits, one per seat, so a DIRECT one needs both seats reached: three entities
    // cannot arrive in a matchUp that holds only two drawPositions. Entered beside an unreached seat, the
    // arrival later meets a double exit already
    // standing, and the convergence written there was refused and dropped (F3, census 9100555). Only
    // the cascade's own write keeps the waiver, as it does with propagation off: refused.
    (propagatingExit || !isDoubleExit(matchUpStatus))
  ) {
    return { ...SUCCESS };
  }
  // A bare `{ winningSide }` with no matchUpStatus requires participants just as much as an
  // explicit COMPLETED does — declaring a winner IS a directing action.
  //
  // Without this the check simply did not run for such an outcome, and the equivalent test in
  // `attemptToModifyScore` (`validToScore`) caught it instead — but that runs LATER, after
  // `noDownstreamDependencies` has already unwound an existing double exit via `removeDoubleExit`,
  // or `attemptToSetWinningSide` has already called `removeDirectedParticipants`. The result was a
  // rejected mutation that had nonetheless destroyed the previous result: measured on
  // MODIFIED_FEED_IN_CHAMPIONSHIP 8/6, a pending propagated exit (WALKOVER, winningSide 1, second
  // side an empty feed slot) was left TO_BE_PLAYED by a call that returned ERR_MISSING_ASSIGNMENTS.
  //
  // Two checks for one condition, one lenient and early, one strict and late, with mutations in
  // between. Making the early one cover the same ground is what keeps the rejection atomic.
  const directingOutcome = matchUpStatus ? participantsRequiredMatchUpStatuses.includes(matchUpStatus) : !!winningSide;

  if (directingOutcome && !requiredParticipants) {
    return decorateResult({
      info: 'matchUpStatus requires assigned participants',
      context: { matchUpStatus, requiredParticipants },
      result: { error: INVALID_MATCHUP_STATUS },
    });
  }

  return { ...SUCCESS };
}

/** `checkParticipants`' refusal, or undefined where it accepts */
function participantsRefusal(args: Parameters<typeof checkParticipants>[0]) {
  const checked = checkParticipants(args);
  return checked?.error ? checked : undefined;
}

/**
 * § 2 row 6's BYE clause: a matchUp opposite a BYE is a BYE, and so is a TEAM dual with its lines, so a call writing a
 * result there is refused before anything is written (`resultOppositeABye`), as v2 refuses it. Under any scoring policy:
 * a BYE takes no result whoever is required to be present for one.
 */
function byeResultRefusal({
  inContextDrawMatchUps,
  inContextMatchUp,
  matchUpStatus,
  matchUpTieId,
  winningSide,
  score,
}: Pick<SetMatchUpStateArgs, 'matchUpStatus' | 'winningSide' | 'score'> & {
  inContextDrawMatchUps?: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  matchUpTieId?: string;
}) {
  const dualMatchUp = matchUpTieId
    ? inContextDrawMatchUps?.find((candidate) => candidate.matchUpId === matchUpTieId)
    : undefined;
  if (!resultOppositeABye({ inContextMatchUp, dualMatchUp, matchUpStatus, winningSide, score })) return undefined;
  return decorateResult({
    result: { error: INVALID_MATCHUP_STATUS },
    ...resultOppositeAByeDetail({ matchUpStatus, winningSide }),
    stack: 'setMatchUpStatus',
  });
}

/**
 * § 2 row 33: a TEAM line is won by a team, so a `winningSide` naming a side of its dual that holds none is refused
 * before anything is written (`lineWinnerSeatEmpty`), as v2 refuses it. A scoring policy that does not require
 * participants lets it through, as it does row 6; the cascade's own writes are not asked.
 */
function lineWinnerSeatRefusal({
  inContextDrawMatchUps,
  propagatingExit,
  appliedPolicies,
  matchUpTieId,
  winningSide,
}: Pick<SetMatchUpStateArgs, 'propagatingExit' | 'winningSide'> & {
  inContextDrawMatchUps?: HydratedMatchUp[];
  appliedPolicies?: PolicyDefinitions;
  matchUpTieId?: string;
}) {
  if (!matchUpTieId || propagatingExit) return undefined;
  if (appliedPolicies?.[POLICY_TYPE_SCORING]?.requireParticipantsForScoring === false) return undefined;
  const dualMatchUp = inContextDrawMatchUps?.find((candidate) => candidate.matchUpId === matchUpTieId);
  if (!lineWinnerSeatEmpty({ dualMatchUp, winningSide })) return undefined;
  return decorateResult({
    result: { error: MISSING_ASSIGNMENTS },
    ...lineWinnerSeatEmptyDetail(winningSide),
    stack: 'setMatchUpStatus',
  });
}

function isWalkoverStatus(status?: string) {
  return !!status && [WALKOVER, DOUBLE_WALKOVER].includes(status);
}

function outcomePolicies(params: SetMatchUpStateArgs): PolicyDefinitions {
  const { tournamentRecord, drawDefinition, event } = params;
  const { appliedPolicies = {} } = getAppliedPolicies({
    policyTypes: [POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING, POLICY_TYPE_ROUND_ROBIN_TALLY],
    tournamentRecord,
    drawDefinition,
    event,
  });
  if (isObject(params.policyDefinitions)) Object.assign(appliedPolicies, params.policyDefinitions);
  return appliedPolicies;
}

/**
 * A recorded result downstream fixes the KIND of this outcome: a correction from an exit to a
 * played result, or the reverse, is refused above every mutation when the loser's path holds one. The cascade's own
 * writes are not corrections and are not asked.
 */
/**
 * A qualifier placed into, or swapped in, a MAIN seat must be an identified participant: asked here, before the outcome
 * is written, so the refusal cannot follow a written result. A dual's line is left to the placement itself.
 */
function qualifierRefusal(
  params: QualifierOutcome & {
    appliedPolicies?: PolicyDefinitions;
    qualifierAdvancing?: unknown;
    qualifierChanging?: unknown;
    matchUpTieId?: string;
  },
) {
  if (params.matchUpTieId) return undefined;
  const progression = params.appliedPolicies?.[POLICY_TYPE_PROGRESSION];
  const replacement =
    params.qualifierChanging && progression?.autoReplaceQualifiers ? qualifierReplacementRefusal(params) : undefined;
  if (replacement) return replacement;
  return params.qualifierAdvancing && progression?.autoPlaceQualifiers ? qualifierPlacementRefusal(params) : undefined;
}

function correctionKindRefusal({
  inContextDrawMatchUps,
  inContextMatchUp,
  loserTargetLink,
  matchUp,
  params,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  inContextMatchUp?: HydratedMatchUp;
  loserTargetLink?: DrawLink;
  params: SetMatchUpStateArgs;
  matchUp: MatchUp;
}) {
  if (params.propagatingExit) return undefined;
  const kindChange = correctionKindChange({
    propagateRetirementAsExit: params.propagateRetirementAsExit,
    loserTargetLink,
    propagateExitStatus: params.propagateExitStatus,
    matchUpStatus: params.matchUpStatus,
    winningSide: params.winningSide,
    inContextDrawMatchUps,
    inContextMatchUp,
    drawDefinition: params.drawDefinition,
    matchUp,
  });
  if (!kindChange) return undefined;
  return decorateResult({
    result: { error: CANNOT_CHANGE_OUTCOME },
    info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
    context: {
      currentMatchUpStatus: matchUp.matchUpStatus,
      blockingMatchUpId: kindChange.blockingMatchUpId,
      matchUpStatus: params.matchUpStatus,
    },
    stack: 'correctionKind',
  });
}

/** the loser of the linked round has already been directed under the previous outcome (row 12) */
function feedEligibilityRefusal(args: Parameters<typeof feedEligibilityChange>[0]) {
  const eligibilityChange = feedEligibilityChange(args);
  if (!eligibilityChange) return undefined;
  return decorateResult({
    result: { error: CANNOT_CHANGE_FEED_ELIGIBILITY },
    info: 'the loser of the linked round has already been directed under the previous outcome',
    context: {
      currentMatchUpStatus: args.matchUp?.matchUpStatus,
      blockingMatchUpId: eligibilityChange.sourceRoundMatchUpId,
      matchUpStatus: args.matchUpStatus,
    },
    stack: 'feedEligibility',
  });
}

/** Check the line tally before it can change its dual or direct either team. */
function lineProjectionRefusal(
  args: Parameters<typeof lineFeedEligibilityChange>[0] & { projectsByeWinner?: boolean },
) {
  const eligibilityChange = lineFeedEligibilityChange(args);
  if (!eligibilityChange) {
    if (args.projectsByeWinner)
      return decorateResult({
        result: { error: INVALID_MATCHUP_STATUS },
        info: 'a BYE cannot win a TEAM dual',
        stack: 'lineProjection',
      });
    return undefined;
  }
  return decorateResult({
    result: { error: CANNOT_CHANGE_FEED_ELIGIBILITY },
    info: 'the line relabels its dual, whose loser has already been directed under the previous outcome',
    context: {
      currentMatchUpStatus: args.dualMatchUp?.matchUpStatus,
      blockingMatchUpId: eligibilityChange.sourceRoundMatchUpId,
      matchUpStatus: COMPLETED,
    },
    stack: 'feedEligibility',
  });
}

// Retain the existing internal import surface while consumers move to the query.
export {
  missingDrawPositionsRefusal,
  type MissingDrawPositionsParams,
} from '@Query/matchUp/missingDrawPositionsRefusal';
