import { changedProvenanceRefusal, unmigratedProvenanceRefusal } from '@Mutate/matchUps/outcome/provenanceWrite';
import { progressExitStatus, type CarriedExitContext } from '@Mutate/matchUps/drawPositions/progressExitStatus';
import { callStatusReasons, readStatusReasonsInput } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { recordSettleEvent, withoutSettleTelemetry } from '@Mutate/matchUps/matchUpStatus/settleTelemetry';
import { inheritedMatchUpFormat, inheritedMatchUpType } from '@Query/hierarchical/inheritedMatchUpFormat';
import { missingRoundNumberRefusal } from '@Mutate/matchUps/matchUpStatus/missingRoundNumberRefusal';
import { FORWARD_SETTLE_EXHAUSTED } from '@Mutate/matchUps/matchUpStatus/settleForwardConsequences';
import { resolveRotatingPartnerOutcome } from '@Query/drawDefinition/resolveRotatingPartnerOutcome';
import { checkMatchUpFormatApplication } from '@Mutate/matchUps/matchUpFormat/applyMatchUpFormat';
import { announceGoesTo, setMatchUpState } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { lapsingDeclines, type DeclinedSeat } from '@Query/drawDefinition/positionActionRefusal';
import { withoutZeroZeroTiebreak } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { levelDualDecisionRefusal } from '@Mutate/matchUps/matchUpStatus/levelDualDecision';
import { changedMatchUps, readBefore } from '@Mutate/matchUps/outcome/plan/recordedDiff';
import { removeAssignment } from '@Mutate/drawDefinitions/removeDrawPositionAssignment';
import { resolveTournamentRecords } from '@Helpers/parameters/resolveTournamentRecords';
import { matchUpHoldsScheduling } from '@Query/matchUps/scheduling/byeTargetScheduling';
import { unstampedResults } from '@Mutate/matchUps/matchUpStatus/reconcileScoredTimes';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { forceProvenanceWrite } from '@Mutate/matchUps/outcome/forceProvenanceWrite';
import { getDeciderSnapshot } from '@Mutate/matchUps/matchUpStatus/reconcileDecider';
import { withClosedFinalRelabel } from '@Mutate/matchUps/outcome/closedFinalRelabel';
import { settleAfterWrite } from '@Mutate/matchUps/matchUpStatus/settleAfterWrite';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { matchUpWillNeverBePlayed } from '@Helpers/scheduling/schedulePredicates';
import { withAssignmentWrites } from '@Mutate/matchUps/outcome/assignmentNotices';
import { withOutcomeWriterNotices } from '@Mutate/matchUps/outcome/resultNotices';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { collectionChoiceOutcomeRefusal } from '@Query/matchUp/collectionChoice';
import { isAggregateFormat } from '@Helpers/matchUpFormatCode/isAggregateFormat';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { noScoreSubmitted } from '@Mutate/matchUps/outcome/noScoreSubmitted';
import { lapseDeclines } from '@Mutate/drawDefinitions/resetDrawDefinition';
import { getDeciderFinals } from '@Query/drawDefinition/deciderStructures';
import { validateDrawTallyOptions } from '@Validators/validateTallyPolicy';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { decidedResultRefusal, isDecidedOutsideScore } from '@Scoring/analysis/decidedResult';
import { isPartialDualScore } from '@Scoring/analysis/isPartialDualScore';
import { tiebreakPointsWarnings } from '@Scoring/analysis/validateScore';
import { getMatchUpFormat } from '@Query/hierarchical/getMatchUpFormat';
import { dualTeams } from '@Mutate/matchUps/score/clearDualLineResults';
import { outcomeSnapshot } from '@Query/outcomeAccount/outcomeSnapshot';
import { annotateScoreSets } from '@Query/matchUps/addMatchUpContext';
import { outcomeAccount } from '@Query/outcomeAccount/outcomeAccount';
import { scorecardReset } from '@Mutate/matchUps/outcome/scorecardReset';
import { decideOutcomeV2 } from '@Mutate/matchUps/outcome/decide';
import { decorateResult } from '@Functions/global/decorateResult';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { matchUpScore } from '@Scoring/views/matchUpScore';
import { replayedInstants } from '@Tools/replayedInstants';
import { cloneData, cloneState } from '@Tools/cloneState';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { holdGoesTo } from '@Query/matchUps/addGoesTo';
import { replayedDraws } from '@Tools/replayedDraws';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { isDoubleExit } from '@Validators/isExit';
import { findPolicy } from '@Acquire/findPolicy';
import { findEvent } from '@Acquire/findEvent';
import { isString } from '@Tools/objects';
import {
  cycleModifiedTournamentIds,
  cycleModifiedTopics,
  restoreMutationStatus,
  readMutationStatus,
  getNoticeBuffer,
  setNoticeBuffer,
  markModified,
} from '@Global/state/globalState';

// constants and types
import { DrawDefinition, Event, MatchUp, Set as SetType, Structure, Tournament } from '@Types/tournamentTypes';
import { POLICY_TYPE_SCORING, POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import { resolveScoreDomain, scoreDomainViolation } from '@Scoring/analysis/scoreDomain';
import type { RecordCopy } from '@Mutate/matchUps/outcome/types';
import { DRAW_DEFINITION, MATCHUP_ID } from '@Constants/attributeConstants';
import { SCHEDULE_PRESERVED_ON_EXIT } from '@Constants/scheduleConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/matchUpTypes';
import {
  INVALID_SCORE,
  INVALID_VALUES,
  INVALID_WINNING_SIDE,
  MISSING_TOURNAMENT_RECORD,
  SETTLE_BOUND_REACHED,
} from '@Constants/errorConditionConstants';
import {
  MatchUpOutcome,
  MatchUpsMap,
  PolicyDefinitions,
  ResultType,
  ResultWarning,
  TournamentRecords,
  MatchUpScheduleRequest,
} from '@Types/factoryTypes';

/**
 * Sets either matchUpStatus or score and winningSide; values to be set are passed in outcome object.
 * Public API for setting matchUpStatus or score and winningSide.
 */

type SetMatchUpStatusArgs = {
  /** Permit this write on matchUps whose side-exit provenance still uses numeric keys. */
  force?: boolean;
  tournamentRecords?: { [key: string]: Tournament };
  policyDefinitions?: PolicyDefinitions;
  disableScoreValidation?: boolean;
  allowChangePropagation?: boolean;
  propagateExitStatus?: boolean;
  propagateRetirementAsExit?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  disableAutoCalc?: boolean;
  enableAutoCalc?: boolean;
  matchUpFormat?: string;
  tournamentId?: string;
  setTBlast?: boolean; // when true, the tiebreak score always appears last in set score string; when false, the tiebreak score is listed in parentheses after the losing set score
  matchUpId: string;
  eventId?: string;
  drawId?: string;
  schedule?: MatchUpScheduleRequest;
  notes?: string;
  event?: Event;
  outcome?: MatchUpOutcome;
  /**
   * Add `outcomeAccount` to a successful result: what the call changed in the draw, as events with their causes.
   * Pass it to `describeOutcome` for the same account in words.
   */
  returnOutcomeAccount?: boolean;
  /** private to the bulk writers: what to return, unwritten, for a call v2 neither refuses nor owns */
  bound?: { unowned: ResultType };
};
/**
 * Find the draw from a `drawId` when no `drawDefinition` was passed.
 *
 * A convenience for a direct caller: the engine always hands over a `drawDefinition`. It writes what
 * it finds onto `params`, which is what the rest of `setMatchUpStatus` reads.
 */
function resolveDrawDefinition(params: SetMatchUpStatusArgs, tournamentRecords: TournamentRecords) {
  // with nothing to find it BY there is nothing to look for, and the caller is told what is missing
  if (params.drawDefinition || (!params.drawId && !params.eventId)) return undefined;

  const tournamentRecord =
    params.tournamentRecord ?? (params.tournamentId ? tournamentRecords[params.tournamentId] : undefined);
  params.tournamentRecord ??= tournamentRecord;

  const result = findEvent({
    eventId: params.eventId,
    drawId: params.drawId,
    tournamentRecord,
  });
  if (result.error) return result;
  if (result.drawDefinition) params.drawDefinition = result.drawDefinition;
  params.event = result.event;

  return undefined;
}

export function setMatchUpStatus(params: SetMatchUpStatusArgs) {
  // DECISION: Validate required parameters before any processing
  // WHY: Fail fast if essential data is missing. `matchUpId` is asked for here; `drawDefinition` is
  // asked for BELOW, once the draw has had its chance to be found from a `drawId`. Asking for both
  // here refused every caller the resolution exists to serve.
  const paramsCheck = checkRequiredParameters(params, [{ [MATCHUP_ID]: true }]);
  if (paramsCheck.error) return paramsCheck;

  // DECISION: Resolve tournament records to support multi-tournament operations
  // WHY: Enables setting matchUp status across multiple tournaments in a single operation
  const tournamentRecords = resolveTournamentRecords(params);
  const resolved = resolveDrawDefinition(params, tournamentRecords);
  if (resolved?.error) return resolved;

  const drawCheck = checkRequiredParameters(params, [{ [DRAW_DEFINITION]: true }]);
  if (drawCheck.error) return drawCheck;

  // The schedule and result are one call. A direct caller must supply the record
  // even when the result alone could be planned from the draw.
  if (params.schedule && params.outcome && !params.tournamentRecord) {
    const stack = 'setMatchUpStatus';
    return decorateResult({ result: { error: MISSING_TOURNAMENT_RECORD, stack: [stack] }, stack });
  }

  // read before the write only when asked: the account compares this reading with one taken after
  const before = params.returnOutcomeAccount ? accountReading(params) : undefined;

  let result: ResultType;
  if (params.force === true) {
    const { tournamentRecord, drawDefinition, event, matchUpId } = params;
    result = forceProvenanceWrite({
      records: { tournamentRecord, drawDefinition, event, tournamentRecords },
      matchUpId,
      run: (records) => setResolvedMatchUpStatus({ ...params, ...records }, resolveTournamentRecords(records)),
    });
  } else {
    result = setResolvedMatchUpStatus(params, tournamentRecords);
  }

  // A refusal can name a stored matchUp directly or through a copy mapped back to the record.
  // Detach the whole context together so references within it still agree.
  if (result.error && result.context?.matchUp) return { ...result, context: cloneData(result.context) };
  if (!before || !result.success) return result;

  const { matchUpId, drawId, outcome } = params;
  const request = {
    matchUpId,
    ...(drawId ? { drawId } : {}),
    ...(outcome?.matchUpStatus ? { matchUpStatus: outcome.matchUpStatus } : {}),
    ...(outcome?.winningSide ? { winningSide: outcome.winningSide } : {}),
  };
  return { ...result, outcomeAccount: outcomeAccount({ before, after: accountReading(params), request }) };
}

/** the draw as stored now, found again from the record so a reading never follows a stale reference */
function accountReading({ tournamentRecord, drawDefinition, event }: SetMatchUpStatusArgs) {
  const found = tournamentRecord ? findEvent({ tournamentRecord, drawId: drawDefinition.drawId }) : undefined;
  return outcomeSnapshot({
    drawDefinition: found?.drawDefinition ?? drawDefinition,
    event: found?.event ?? event,
    tournamentRecord,
  });
}

/** the score domain a call's scores are checked against: the draw's competitionProfile, else the scoring policy */
function callScoreDomain({
  policyDefinitions,
  tournamentRecord,
  drawDefinition,
  event,
}: Pick<SetMatchUpStatusArgs, 'policyDefinitions' | 'tournamentRecord' | 'drawDefinition' | 'event'>) {
  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord, drawDefinition, event });
  return resolveScoreDomain({
    appliedPolicies: { ...appliedPolicies, ...policyDefinitions },
    competitionProfile: drawDefinition?.competitionProfile,
  });
}

function scoreDomainRefusal({
  policyDefinitions,
  tournamentRecord,
  drawDefinition,
  outcome,
  event,
}: Pick<SetMatchUpStatusArgs, 'policyDefinitions' | 'tournamentRecord' | 'drawDefinition' | 'outcome' | 'event'>) {
  const sets = outcome?.score?.sets;
  if (!sets?.length) return undefined;
  const scoreDomain = callScoreDomain({ policyDefinitions, tournamentRecord, drawDefinition, event });
  const violation = scoreDomainViolation(sets, scoreDomain);
  if (!violation) return undefined;
  return {
    result: { error: INVALID_SCORE },
    info: 'a score lies outside the score domain',
    context: { scoreDomain, ...violation },
  };
}

function setResolvedMatchUpStatus(params: SetMatchUpStatusArgs, tournamentRecords: TournamentRecords): ResultType {
  const stack = 'setMatchUpStatus';
  const {
    disableScoreValidation,
    policyDefinitions,
    tournamentRecord,
    disableAutoCalc,
    enableAutoCalc,
    drawDefinition,
    matchUpId,
    schedule,
    event,
    notes,
  } = params;

  // DECISION: Accept matchUpFormat from either direct param or nested in outcome
  // WHY: Provides flexibility in how API is called - format can be set along with status/score
  // ONE map for the whole call. `setMatchUpState` builds this itself unless handed one; building it
  // here instead lets the preflight, the before-snapshot and the warning below read the same flat array
  // the cascade writes through, so none of them walks the draw again. Its matchUps are the live objects.
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const callMatchUp = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === matchUpId);
  if (params.force !== true) {
    const refusal = unmigratedProvenanceRefusal(callMatchUp);
    if (refusal) return decorateResult({ result: { error: refusal.error }, info: refusal.info, stack });
  }
  // the cascade's targets need every round-outcome matchUp's roundNumber; a record without one is refused unwritten
  const roundNumberRefusal = missingRoundNumberRefusal(drawDefinition);
  if (roundNumberRefusal) return roundNumberRefusal;
  // a result whose loser declined the consolation (their seat replaced with a BYE) lapses that decline when it is
  // cleared or its winner changes: the BYE is removed and the seat's links re-enabled, then the result is entered in
  // the same pass; a refusal restores the draw from a copy taken first, so it writes nothing (every pipeline alike)
  const lapsing = lapsingDeclines({ drawDefinition, matchUpsMap, matchUpId, winningSide: params.outcome?.winningSide });
  if (lapsing.length) return withOutcomeWriterNotices(params, matchUpId, () => lapseThenSet(params, lapsing));
  const rotating = preflightOutcome(params, matchUpsMap);
  if (rotating.error) return rotating;
  params = { ...params, ...rotating, outcome: params.outcome && { ...params.outcome, ...rotating } };
  const matchUpFormat = requestedMatchUpFormat(params);

  // DECISION: Look up scoring policy for this tournament/event
  // WHY: Policies control validation rules and behavior (e.g., whether to require participants for scoring)
  const { policy } = findPolicy({
    policyType: POLICY_TYPE_SCORING,
    tournamentRecord,
    event,
  });

  // THE POLICY GOVERNS, both ways. An applied scoring policy that SPEAKS on a flag, true or false, wins
  // over anything on the call; the call decides only where the policy is silent. Under a policy that says a
  // retiree cannot continue, a tournament director cannot let that participant continue in the draw.
  // Before this, params won (`propagateRetirementAsExit`) or a truthy param won (`||`, the other
  // two), so a caller could override its federation's rule. The same rule for all three:
  // `policy ?? param ?? default`. `POLICY_SCORING_DEFAULT` is SILENT on all three, so a provider
  // that attaches it leaves the decision to the call; a provider that forbids sets `false`.
  const allowChangePropagation = policy?.allowChangePropagation ?? params.allowChangePropagation ?? undefined;
  const propagateExitStatus = policy?.propagateExitStatus ?? params.propagateExitStatus ?? undefined;
  // absent both, FALSE: a retiree is out of a MATCH, not out of the EVENT, unless the policy says so
  const propagateRetirementAsExit = policy?.propagateRetirementAsExit ?? params.propagateRetirementAsExit ?? false;

  const { outcome, setTBlast } = params;

  // DECISION: Validate winningSide is 1 or 2 (or undefined)
  // WHY: winningSide represents which side won - only 1 (side 1) or 2 (side 2) are valid
  // Catching invalid values here prevents downstream errors
  // a winningSide is 1 or 2, or it is absent: 0 is refused, never read as absent
  if (outcome?.winningSide != null && ![1, 2].includes(outcome.winningSide)) {
    return { error: INVALID_WINNING_SIDE };
  }

  // SCORES LIE IN THE SCORE DOMAIN, checked before the first write: whole numbers from 0 unless the scoring policy, or
  // the draw's competitionProfile (which takes precedence), declares otherwise
  const domainRefusal = scoreDomainRefusal({ ...params, outcome });
  if (domainRefusal) return decorateResult({ ...domainRefusal, stack });

  // REASONS ARE READ ONCE, HERE, keyed as they are stored: `sideStatusCodes`, `matchUpStatusCode`, and the explicit
  // `clearStatusCodes`. Refused before the first write, as an invalid winner is.
  const reasons = readStatusReasonsInput(outcome);
  if (reasons.error) return decorateResult({ result: { error: reasons.error }, info: reasons.info, stack });

  // NOTES ARE VALIDATED BEFORE THE FIRST WRITE. They are written last, onto the matchUp, after `modifyMatchUpScore` has
  // already written its score and status, and `addNotes` refused `notes: 123` there: an error over a result that had
  // landed (an error leaves the record unchanged, and no mutation relies on rollback). Asked here with
  // `addNotes`' own rule, so that write cannot fail (`refusedBeforeTheFirstWrite.test.ts`).
  if (notes && !isString(notes) && !(notes as { testing?: boolean })?.testing) {
    return decorateResult({ result: { error: INVALID_VALUES }, info: 'notes must be a string', stack });
  }

  // DECISION: VALIDATE the matchUpFormat here; do not WRITE it here.
  // WHY: this used to call `applyMatchUpFormat`, which persists the format onto the matchUp, before
  // the outcome had been validated at all — so a refused outcome left the new format behind. A call
  // that returns an error must change nothing (`ERROR_IMPLIES_NO_MUTATION`).
  // The write is not lost by moving it: every outcome path funnels through `modifyMatchUpScore`,
  // whose `applyScoreAndStatus` persists `matchUpFormat` once the outcome is accepted. Validation
  // still has to happen up here, because score validation below is resolved against this format and
  // an unrecognised one must be refused before any of it runs.
  if (matchUpFormat) {
    const check = checkMatchUpFormatApplication({ drawDefinition, matchUpFormat, matchUpId, event });
    if (check.error) return check;
  }

  // DECISION: score strings are DERIVED from score.sets — never accepted from the caller
  // WHY: validateScore only type-checks scoreStringSide1/scoreStringSide2; nothing compares them to
  // score.sets. Previously generation was skipped whenever the caller supplied a string, so an
  // integration that sent its own strings bypassed generation permanently and factory persisted
  // strings it could never emit and its own parseScoreString could not round-trip — including
  // set scores present in the string but absent from sets. Regenerating unconditionally makes
  // score.sets the single source of truth. See competition-factory#4564.
  if (outcome?.score?.sets) {
    // DECISION: resolve the matchUp's effective format rather than relying on outcome.matchUpFormat
    // WHY: generateScoreString needs the format to recognize a tiebreak-only deciding set (F:TB10) and
    // render it as [10-8]. The format usually lives on the matchUp, not on the outcome, so spreading
    // outcome alone left it undefined and the deciding set rendered as a plain game score.
    // Resolution failure yields undefined — the same format-less rendering as before, never worse.
    const effectiveMatchUpFormat = resolveScoreFormat({
      tournamentRecord,
      drawDefinition,
      matchUpId,
      event,
      matchUpFormat,
    });

    // DECISION: Filter out empty sets BEFORE generating score strings
    // WHY: Prevents invalid/incomplete sets from being saved, and filtering afterwards left the
    // generated string describing a set that had just been removed from score.sets
    const sets = recordedSets(outcome, effectiveMatchUpFormat).map(withoutZeroZeroTiebreak);

    const { score: scoreObject } = matchUpScore({
      ...outcome,
      matchUpFormat: effectiveMatchUpFormat,
      score: { ...outcome.score, sets },
      setTBlast,
    });
    // matchUpScore carries forward every non-derived attribute of the score it was handed
    // (score.side1PointScore and friends), so assigning its result is not lossy
    outcome.score = scoreObject;
  }

  // A decision on an automatic team must explain the existing aggregate.
  // Judge a manual decision first, independently of any points already played.
  if (!disableAutoCalc) keepDualAggregate({ enableAutoCalc, stored: callMatchUp, outcome });
  const levelDual = levelDualRefusal({ ...params, matchUpsMap, stored: callMatchUp, outcome });
  if (levelDual) return decorateResult({ result: levelDual, stack });
  // A decision on its own keeps the points already recorded. A manual score
  // supplied as strings must not inherit unrelated sets from the lines.
  if (
    disableAutoCalc &&
    isDecidedOutsideScore(outcome?.score) &&
    !outcome?.score?.scoreStringSide1 &&
    !outcome?.score?.scoreStringSide2
  )
    keepDualAggregate({ enableAutoCalc, stored: callMatchUp, outcome });

  // the reasons the call writes on its matchUp, read against those it holds now (`writeStatusReasons`)
  const statusReasons = callStatusReasons(matchUpId, reasons.input, callMatchUp);

  // read BEFORE the mutation: `reconcileDeciders` acts only on a final whose winner has changed
  const finalsBefore = getDeciderFinals(drawDefinition);
  // and the decider structures themselves: the cascade can re-seat a decider while the final's winner stays the same
  const deciderSnapshotBefore = getDeciderSnapshot(drawDefinition);
  // which matchUps already could never be played, so the warning names only what THIS call left so
  // the double exits standing before the call: one that re-derives to a single exit is settled at the end
  const doubleExitsBefore = new Set(
    matchUpsMap.drawMatchUps.filter((matchUp) => isDoubleExit(matchUp.matchUpStatus)).map((m) => m.matchUpId),
  );
  const neverPlayedBefore = new Set(
    matchUpsMap.drawMatchUps.filter((matchUp) => matchUpWillNeverBePlayed({ matchUp })).map((m) => m.matchUpId),
  );

  // The v2 pipeline decides first (§ 2): its refusal is the answer, a call it owns is written by it, and only a call it
  // leaves is run by v1's writers. See `src/mutate/matchUps/outcome/`.
  // A RECORDED CALL DRAWS ONCE. v1 run on a copy (`writeOnCopy`, the recorded cascade) takes its random draws from the
  // source, and they are kept; v1 run on the stored record after it (a recording refused or dropped) is handed those
  // draws first, in order. Every stream is read as v1 alone reads it.
  // AND READS THE CLOCK ONCE. Outside an engine call there is no captured instant, and each stamp reads the source
  // where it is written: the copy's readings are kept and handed, in order, to v1's run on the stored record, so the
  // source is read as v1 alone reads it and both runs stamp the same instants (`replayedInstants.ts`).
  const draws = replayedDraws();
  const instants = replayedInstants();
  let rehearsed = false;
  let rehearsalRefusal: ReturnType<typeof changedProvenanceRefusal>;
  // what this call's v1 run on a copy refused, if it did: the live run is handed the same draws and readings
  let copyRunRefusal: ResultType | undefined;
  const v2 = decideOutcomeV2({
    force: params.force,
    request: {
      statusReasons,
      matchUpStatus: outcome?.matchUpStatus,
      winningSide: outcome?.winningSide,
      score: outcome?.score,
      matchUpFormat,
      matchUpId,
      carries: { schedule, notes },
      flags: {
        ...(scorecardReset in params && { resetScorecard: true as const }),
        allowChangePropagation,
        propagateExitStatus,
        ...(propagateExitStatus !== undefined &&
          params.propagateExitStatus !== propagateExitStatus && { preserveExitDecision: true as const }),
        propagateRetirementAsExit,
        disableScoreValidation,
        scoreDomain: callScoreDomain(params),
        disableAutoCalc,
        enableAutoCalc,
      },
    },
    writeOnCopy: (copy, changed) => draws.record(() => instants.record(() => writeOnCopy(copy, changed))),
    instantsExact: instants.exact,
    recordDraws: draws.record,
    policyDefinitions,
    tournamentRecords,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
  });
  if (v2.refused) return decorateResult({ result: v2.refused, stack });
  // refused by v1 itself, on a copy: its result has been through `runV1`, and is returned as v1 returns it
  if (v2.refusedOnCopy) return v2.refusedOnCopy;
  // a call v2 owns has been written by it (`outcome/apply.ts`); v1 is not asked, and the warnings are v1's own
  // a call recorded whole returns what v1 returned for it on the copy, its warnings among them
  if (v2.owned)
    return v2.recorded ? v2.owned : ownedResult({ owned: v2.owned, params, matchUpsMap, neverPlayedBefore, stack });
  // ONE UNIT OF A BULK CALL: a call v2 neither refuses nor owns is handed back unwritten, and the bulk
  // writer plans it whole on a copy (`outcome/plan/recordedUnit.ts`), so v1 never writes the stored record here
  if (params.bound) return params.bound.unowned;

  const stored: V1Target = {
    deciderSnapshotBefore,
    doubleExitsBefore,
    tournamentRecords,
    finalsBefore,
    matchUpsMap,
    params,
  };
  const refusal = fallbackProvenanceRefusal();
  if (refusal) return decorateResult({ result: refusal, stack });
  return withOutcomeWriterNotices(params, matchUpId, () => draws.replay(() => instants.replay(() => runV1(stored))));

  /** A fallback has no public op list. Reuse the first scoring rehearsal and its clock readings.
   * A route that made no recording still needs one check before its first live write. The copy run's own refusal
   * (any refusal, a settle pass's among them) is the call's: the live run would refuse the same way after writing. */
  function fallbackProvenanceRefusal() {
    // Force ignores historical receipt keys only. It must still honor a
    // refusal discovered by the fallback before writing the stored draw.
    if (rehearsed) return rehearsalRefusal ?? copyRunRefusal;
    const { copy } = cloneState({ tournamentRecord, drawDefinition, event, tournamentRecords });
    const before = readBefore(copy.drawDefinition);
    try {
      withDraftWrites(() =>
        withoutSettleTelemetry(() =>
          draws.record(() =>
            instants.record(() => writeOnCopy(copy, () => changedMatchUps(copy.drawDefinition, before))),
          ),
        ),
      );
    } catch {
      // A scoring exception belongs to the live call, with the writes and readings up to its throw.
    }
    return rehearsalRefusal ?? copyRunRefusal;
  }

  /**
   * RECORDED (`outcome/plan/recordedCall.ts`): this call's v1 write on a copy of the record, with the copy's own map
   * and the readings the settle passes are handed, taken as they are taken above. A call that names several records
   * (every record the engine holds) is handed the copy of each, the one it is made in among them. Not for a call
   * naming a record the copy does not hold.
   */
  function writeOnCopy(copy: RecordCopy, changed?: () => Iterable<MatchUp>) {
    const records = copiedRecords(copy);
    if (!records) return undefined;
    const copied = copy.tournamentRecord;
    const map = getMatchUpsMap({ drawDefinition: copy.drawDefinition });
    const target: V1Target = {
      params: { ...params, ...copy, tournamentRecord: copied as Tournament, tournamentRecords: records },
      doubleExitsBefore: new Set(
        map.drawMatchUps.filter((matchUp) => isDoubleExit(matchUp.matchUpStatus)).map((m) => m.matchUpId),
      ),
      deciderSnapshotBefore: getDeciderSnapshot(copy.drawDefinition),
      finalsBefore: getDeciderFinals(copy.drawDefinition),
      tournamentRecords: records,
      matchUpsMap: map,
    };
    rehearsed = true;
    const ran = runV1(target);
    if (ran.error) copyRunRefusal = ran;
    if (ran.success && changed) {
      const originals = new Map(matchUpsMap.drawMatchUps.map((m) => [m.matchUpId, m]));
      rehearsalRefusal = changedProvenanceRefusal(changed(), params.force === true ? undefined : originals, () =>
        originals.values(),
      );
    }
    return ran;
  }

  /**
   * the records v1 is handed on `copy`: the copy of every record this call names, or undefined where the copy does not
   * hold them all. A call naming one record is handed its copy (or, made in none, the records as named).
   */
  function copiedRecords(copy: RecordCopy): TournamentRecords | undefined {
    const copied = copy.tournamentRecord;
    const named = Object.keys(tournamentRecords);
    if (named.length > 1) {
      const records = copy.tournamentRecords;
      const held = !!records && named.every((tournamentId) => records[tournamentId]?.tournamentId === tournamentId);
      // the call's own record is the copy's: v1 writes it through either name
      return held && (!copied || records[copied.tournamentId] === copied) ? records : undefined;
    }
    if (named.length && named[0] !== copied?.tournamentId) return undefined;
    return copied ? { [copied.tournamentId]: copied } : tournamentRecords;
  }

  function runV1(target: V1Target): ResultType {
    const closed = target.deciderSnapshotBefore.closedFinals;
    const write = () => withAssignmentWrites(target.params, () => writeOutcome(target));
    if (!closed || !outcome?.matchUpStatus || !isDoubleExit(outcome.matchUpStatus) || !noScoreSubmitted(outcome.score))
      return write();
    return withClosedFinalRelabel(
      target.params.drawDefinition,
      target.matchUpsMap.drawMatchUps,
      closed,
      matchUpId,
      outcome.matchUpStatus,
      write,
    );
  }

  function writeOutcome(target: V1Target): ResultType {
    const { params, tournamentRecords, matchUpsMap, finalsBefore, deciderSnapshotBefore, doubleExitsBefore } = target;
    const { tournamentRecord, drawDefinition, event } = params;
    // A REFUSED CALL STORES NONE OF THE MISSING EDGES: a refused call does not store a draw's missing edges, in v1
    // either. `setMatchUpState` writes them before deciding anything, and takes
    // them back on its own refusal; what it held is held here too, for a refusal met after it returned.
    const heldEdges = holdGoesTo({ drawDefinition, matchUpsMap });
    const refuse = (refusal: ResultType) => {
      heldEdges?.release();
      return decorateResult({ result: refusal, stack });
    };

    const unstampedBefore = unstampedResults(matchUpsMap.drawMatchUps);
    const teamsBefore = dualTeams(drawDefinition);
    // DECISION: Delegate to setMatchUpState for core status/score setting logic
    // WHY: Separation of concerns - setMatchUpStatus handles API/validation/orchestration,
    // setMatchUpState handles actual state mutations and participant progression logic
    const result = setMatchUpState({
      clearsResult: isClearOutcome(outcome ?? {}),
      statusReasons,
      matchUpsMap,
      edgesHeld: !!heldEdges,
      matchUpStatus: outcome?.matchUpStatus,
      winningSide: outcome?.winningSide,
      allowChangePropagation,
      disableScoreValidation,
      scoreDomain: callScoreDomain(params),
      score: outcome?.score,
      propagateExitStatus,
      propagateRetirementAsExit,
      tournamentRecords,
      policyDefinitions,
      tournamentRecord,
      disableAutoCalc,
      enableAutoCalc,
      drawDefinition,
      matchUpFormat,
      matchUpId,
      schedule,
      event,
      notes,
    });
    // Exit propagation: the context a direction (or a swap) returned, then any carry it queued behind it
    for (const context of [result.context, ...(result.context?.queuedExitContexts ?? [])]) {
      if (!context?.progressExitStatus) continue;
      const propagated = propagateExitFrom({ context, params, propagateExitStatus });
      if (propagated?.error) return refuse(propagated);
    }
    // A REFUSAL CHANGES NOTHING, so nothing below it runs: no step here may repair, on a refused call, what an earlier
    // call left (census F2, 2026-10-11: the settle step ran after `setMatchUpState` refused, and its reconciliation
    // was the refused call's only write in 55 of 92 refusals after a write).
    if (result.error) return refuse(result);
    const settled = settleAfterWrite({
      unstampedBefore,
      teamsBefore,
      params: { ...params, matchUpId },
      deciderSnapshotBefore,
      propagateExitStatus,
      doubleExitsBefore,
      finalsBefore,
      matchUpsMap,
    });
    if (settled.error) return refuse(settled);
    const warnings = [
      ...(settled.exhausted ? [{ code: FORWARD_SETTLE_EXHAUSTED, matchUpIds: [settled.exhausted] }] : []),
      ...callWarnings({ params, matchUpsMap, neverPlayedBefore, disableScoreValidation, outcome }),
    ];
    if (warnings.length) Object.assign(result, { warnings: [...(result.warnings ?? []), ...warnings] });

    // nothing is refused past here: a call that wrote the draw's missing edges announces the draw, once
    announceGoesTo({ hold: heldEdges, tournamentRecord, drawDefinition, event });

    return decorateResult({ result: withoutPropagationContext(result), stack });
  }
}

/**
 * The keys a direction hands exit propagation in its `context` (`directParticipants`, `directLoser`,
 * `progressExitStatus`, `swapWinnerLoser`'s queue): the loser's next matchUp hydrated, the call's live `matchUpsMap`,
 * and the source's facts. They are plumbing, consumed by `propagateExitFrom` above.
 */
const PROPAGATION_CONTEXT_KEYS = [
  'sourceMatchUpStatus',
  'queuedExitContexts',
  'progressExitStatus',
  'loserParticipantId',
  'sourceWinningSide',
  'sourceMatchUpId',
  'loserMatchUp',
  'matchUpsMap',
];

/** what one run of v1's write is made on: the stored record, or a recorder's copy of it */
type V1Target = {
  deciderSnapshotBefore: ReturnType<typeof getDeciderSnapshot>;
  finalsBefore: ReturnType<typeof getDeciderFinals>;
  tournamentRecords: TournamentRecords;
  doubleExitsBefore: Set<string>;
  params: SetMatchUpStatusArgs;
  matchUpsMap: MatchUpsMap;
};

type LevelDualArgs = Pick<
  SetMatchUpStatusArgs,
  'drawDefinition' | 'disableAutoCalc' | 'enableAutoCalc' | 'outcome' | 'event'
> & {
  matchUpsMap: MatchUpsMap;
  stored?: MatchUp;
};

type KeepDualAggregateArgs = Pick<SetMatchUpStatusArgs, 'enableAutoCalc' | 'outcome'> & { stored?: MatchUp };

/**
 * A dual given a score without sets keeps its aggregate: the score is laid over the dual's own (`isPartialDualScore`).
 * Swapped for it, a level tie's aggregate was wiped when its decision was recorded.
 */
function keepDualAggregate({ enableAutoCalc, stored: dual, outcome }: KeepDualAggregateArgs) {
  // enabling auto-calc projects the dual's whole score from its lines (`handleTeamAutoCalc`)
  if (!outcome || enableAutoCalc || !isPartialDualScore(outcome.score)) return;
  if (dual?.matchUpType === TEAM) outcome.score = { ...dual.score, ...outcome.score };
}

function levelDualRefusal({
  drawDefinition,
  disableAutoCalc,
  enableAutoCalc,
  matchUpsMap,
  stored: dual,
  outcome,
  event,
}: LevelDualArgs) {
  if (dual?.matchUpType !== TEAM) return undefined;
  // A manual winner need not explain a tie produced by the lines.
  // A score submitted with that winner still has to describe its own decision.
  if (disableAutoCalc && outcome?.winningSide && !outcome.score?.sets) {
    // Without submitted sets there is no aggregate to test for a tie.
    // Validate the decision itself, including the method and any shootout.
    return decidedResultRefusal({
      matchUpStatus: outcome.matchUpStatus,
      winningSide: outcome.winningSide,
      score: outcome.score,
      level: true,
    });
  }
  return levelDualDecisionRefusal({
    matchUpStatus: outcome?.matchUpStatus,
    winningSide: outcome?.winningSide,
    score: outcome?.score,
    drawDefinition,
    enableAutoCalc,
    matchUpsMap,
    event,
    dual,
  });
}

/**
 * A RESULT CARRIES NO PLUMBING. A call whose exit propagated returned the propagation's context to its caller: the
 * whole draw's live `matchUpsMap` and a hydrated matchUp in the result of a `setMatchUpStatus`, which an
 * `executionQueue` response then serialised, and which the outcome pipeline v2 could only have matched by hydrating
 * (executor plan § 3.1.1). Once consumed, those keys are dropped; anything else a context holds is kept.
 */
function withoutPropagationContext(result: ResultType): ResultType {
  if (!result.context) return result;
  const context = Object.fromEntries(
    Object.entries(result.context).filter(([key]) => !PROPAGATION_CONTEXT_KEYS.includes(key)),
  );
  return { ...result, context };
}

const setHasValue = (set: SetType) =>
  !!(
    set.side1Score ||
    set.side2Score ||
    set.side1TiebreakScore ||
    set.side2TiebreakScore ||
    set.side1PointScore ||
    set.side2PointScore
  );

/**
 * The sets an outcome records: a set with no value is a placeholder, except a period of an aggregate format that
 * finished 0-0 (a goalless half, a scoreless period or overtime), which counts toward the total and is accepted by
 * the validators. Dropping it lost a played half (`1-0, 0-0` stored as one half) and refused a hockey win with a
 * scoreless period (`1-0, 0-0, 1-0`). A 0-0 period is played when the result is complete, the period closed, or
 * play followed it; a trailing 0-0 in an unfinished match stays a placeholder.
 */
function recordedSets(outcome: MatchUpOutcome, format?: string) {
  const { sets } = outcome.score as { sets: SetType[] };
  const aggregate = isAggregateFormat(parse(format ?? ''));
  const complete = outcome.matchUpStatus === COMPLETED || (!outcome.matchUpStatus && !!outcome.winningSide);
  const goalless = (set: SetType) => isZero(set.side1Score) && isZero(set.side2Score);
  return sets.filter(
    (set, index) =>
      setHasValue(set) ||
      (aggregate &&
        goalless(set) &&
        (complete ||
          !!(set as { segmentComplete?: boolean }).segmentComplete ||
          sets.slice(index + 1).some(setHasValue))),
  );
}

const isZero = (value: unknown) => value !== null && value !== '' && value !== undefined && Number(value) === 0;

/**
 * A WARNING IN THE SUCCESS PAYLOAD: the score was recorded, and a set in it was decided by its tiebreak
 * with no tiebreak points (`7-6` alone) — accepted because results feeds record it so often. Read off
 * the RECORDED matchUp in context, so the format is the one the score
 * was validated against — a TEAM line's comes from its collection — and a dual's tally is never asked.
 */
function recordedScoreWarnings({
  drawDefinition,
  matchUpId,
  event,
}: {
  drawDefinition: DrawDefinition;
  matchUpId: string;
  event?: Event;
}): ResultWarning[] {
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const { matchUp, structure } = findDrawMatchUp({ drawDefinition, matchUpsMap, matchUpId, inContext: false });
  if (!matchUp) return [];
  // the format and type are inherited from where they are stored (`inheritedMatchUpFormat`); nothing is hydrated
  const collectionDefinition = lineCollection({ drawDefinition, matchUpsMap, structure, matchUp, event });
  const inheritance = { collectionDefinition, drawDefinition, structure, matchUp, event };
  const inheritedType = inheritedMatchUpType(inheritance);
  if ((stored(matchUp.matchUpType) ?? inheritedType) === TEAM) return [];
  const inheritedFormat = inheritedMatchUpFormat(inheritance);
  // a format stored on the matchUp is the one read, a line's too; a dual has none of its own
  const matchUpFormat = stored(matchUp.matchUpFormat) ?? (inheritedType === TEAM ? undefined : inheritedFormat);
  // the sets as a matchUp in context carries them: in order, a tiebreak-only set's points in its tiebreak fields
  const recorded = { score: makeDeepCopy(matchUp.score, false, true) };
  if (inheritedFormat && recorded.score?.scoreStringSide1) annotateScoreSets(recorded, inheritedFormat);
  return tiebreakPointsWarnings(recorded.score?.sets, matchUpFormat);
}

/** a stored attribute as a matchUp in context carries it: an empty one is not carried */
const stored = <T>(value: T | null | undefined | ''): T | undefined => (value || undefined) as T | undefined;

/** a TEAM line's collection: from its own tieFormat, else its dual's, which falls back to the structure, draw, event */
function lineCollection({
  drawDefinition,
  matchUpsMap,
  structure,
  matchUp,
  event,
}: {
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
}) {
  if (!matchUp.collectionId) return undefined;
  const ownFormat = !!(matchUp.tieFormat ?? matchUp.tieFormatId);
  const dual = ownFormat
    ? undefined
    : matchUpsMap?.drawMatchUps.find((candidate) =>
        candidate.tieMatchUps?.some((line) => line.matchUpId === matchUp.matchUpId),
      );
  const { tieFormat } = resolveTieFormat({ matchUp: dual ?? matchUp, drawDefinition, structure, event });
  return tieFormat?.collectionDefinitions?.find((definition) => definition.collectionId === matchUp.collectionId);
}

/**
 * A WARNING IN THE SUCCESS PAYLOAD: this call left a BYE or a produced exit holding a court or a time.
 *
 * Read off the call's own `matchUpsMap` — no walk of the draw beyond the one the cascade already made.
 *
 * The draw state is right — the placement is PRESERVED, by the rule `byeScheduling.ts` states, so a
 * director mid-swap does not lose their plan — and the read side flags the slot
 * (`CONFLICT_BYE_SCHEDULED`, `CONFLICT_EXIT_SCHEDULED`). What the read side cannot do is tell the
 * client that just made the mutation, at the moment it can offer "release these slots?". This does.
 * Additive and state-free: `executionQueue` passes it through like any other result field, and
 * nothing here snapshots or restores. For recoverability the schedules are kept, and the success
 * payload carries a warning that clients can respond to: both.
 *
 * Only matchUps that became unplayable IN THIS CALL are named: a BYE that held a court before the
 * call was reported when it was placed, and repeating it on every later score would be noise.
 */
function schedulePreservedWarnings({
  neverPlayedBefore,
  matchUps,
}: {
  neverPlayedBefore: Set<string>;
  matchUps: MatchUp[];
}): ResultWarning[] {
  const matchUpIds = matchUps
    .filter(
      (matchUp) =>
        !neverPlayedBefore.has(matchUp.matchUpId) &&
        matchUpWillNeverBePlayed({ matchUp }) &&
        matchUpHoldsScheduling({ matchUp }),
    )
    .map((matchUp) => matchUp.matchUpId);
  return matchUpIds.length ? [{ code: SCHEDULE_PRESERVED_ON_EXIT, matchUpIds }] : [];
}

function requestedMatchUpFormat(params: SetMatchUpStatusArgs) {
  return params.matchUpFormat || params.outcome?.matchUpFormat;
}

function resolveScoreFormat(params: SetMatchUpStatusArgs) {
  if (params.matchUpFormat != null) return params.matchUpFormat;
  // the hierarchy is read through the record; without one (a mocksEngine draw) only a passed format is known
  const { tournamentRecord } = params;
  return tournamentRecord ? getMatchUpFormat({ ...params, tournamentRecord })?.matchUpFormat : undefined;
}

/** A tally failure must be discovered before the score or stored position tallies are changed. */
function preflightTallyPolicy(params: SetMatchUpStatusArgs): ResultType {
  const { tournamentRecord, drawDefinition, event, policyDefinitions } = params;
  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord, drawDefinition, event });
  const inherited = validateDrawTallyOptions(appliedPolicies?.[POLICY_TYPE_ROUND_ROBIN_TALLY]);
  return inherited.error ? inherited : validateDrawTallyOptions(policyDefinitions?.[POLICY_TYPE_ROUND_ROBIN_TALLY]);
}

function preflightOutcome(params: SetMatchUpStatusArgs, matchUpsMap: MatchUpsMap) {
  // an unresolved captain's choice refuses before anything is written
  const choice = collectionChoiceOutcomeRefusal({ ...params, matchUpsMap });
  if (choice) return choice;
  const tallyValidation = preflightTallyPolicy(params);
  if (tallyValidation.error) return tallyValidation;
  const { drawDefinition, event, matchUpId } = params;
  return resolveRotatingPartnerOutcome({
    drawDefinition,
    event,
    matchUpId,
    ...params.outcome,
    matchUpFormat: requestedMatchUpFormat(params),
  });
}

/**
 * DECISION: Use iterative loop instead of recursion for multi-level propagation
 * WHY: In structures like COMPASS draws, exit status may propagate through multiple levels
 * (e.g., East → West → South → Southeast). Iteration is safer than deep recursion.
 * Failsafe prevents infinite loops if there's a circular reference or bug.
 *
 * A REFUSED WRITE IS RETURNED, never dropped. The loop used to read only `context`, so a
 * refusal here reported success over a draw the cascade had left half-written.
 */
function propagateExitFrom({
  propagateExitStatus,
  context,
  params,
}: {
  // the loser's consolation matchUp, which the bound below names
  context: NonNullable<ResultType['context']> & CarriedExitContext;
  propagateExitStatus?: boolean;
  params: SetMatchUpStatusArgs;
}): ResultType | undefined {
  let immediateFeederId: string | undefined;
  let iterate = true;
  let failsafe = 0;
  while (iterate && failsafe < SETTLE_PASS_LIMITS.exitLevels) {
    iterate = false;
    failsafe += 1;
    // set the consolation matchUp's status (e.g. WALKOVER when only one participant has arrived)
    const progressResult = progressExitStatus({
      immediateFeederId,
      directLoser: failsafe === 1 && context.sourceMatchUpId === params.matchUpId,
      sourceMatchUpStatus: context.sourceMatchUpStatus,
      sourceWinningSide: context.sourceWinningSide,
      loserParticipantId: context.loserParticipantId,
      sourceMatchUpId: context.sourceMatchUpId,
      propagateExitStatus,
      tournamentRecord: params.tournamentRecord,
      loserMatchUp: context.loserMatchUp,
      matchUpsMap: context.matchUpsMap,
      drawDefinition: params.drawDefinition,
      event: params.event,
    });
    if (progressResult.error) return progressResult;
    // the consolation matchUp itself may feed another level of consolation
    if (progressResult.context?.loserMatchUp) {
      immediateFeederId = context.loserMatchUp?.matchUpId;
      Object.assign(context, progressResult.context);
      iterate = true;
    }
  }
  // stopped at the bound with a level still to propagate to: refused, and recorded for the census
  if (iterate) {
    recordSettleEvent({ kind: 'bound', site: 'propagateExitFrom', detail: context.loserMatchUp?.matchUpId });
    return { error: SETTLE_BOUND_REACHED, info: 'propagateExitFrom' };
  }
  return undefined;
}

/** what a call that succeeded warns of, whichever pipeline wrote it: a schedule kept on what can no longer be played,
 * and a recorded score its format does not support */
type CallWarningsArgs = {
  outcome?: SetMatchUpStatusArgs['outcome'];
  params: SetMatchUpStatusArgs;
  disableScoreValidation?: boolean;
  neverPlayedBefore: Set<string>;
  matchUpsMap: MatchUpsMap;
};
function callWarnings({ params, matchUpsMap, neverPlayedBefore, disableScoreValidation, outcome }: CallWarningsArgs) {
  return [
    ...schedulePreservedWarnings({ matchUps: matchUpsMap.drawMatchUps, neverPlayedBefore }),
    ...(disableScoreValidation || !outcome?.score?.sets?.length ? [] : recordedScoreWarnings(params)),
  ];
}

/** a call v2 wrote: its result, with the warnings v1 would add for the same write */
type OwnedResultArgs = {
  params: SetMatchUpStatusArgs;
  neverPlayedBefore: Set<string>;
  matchUpsMap: MatchUpsMap;
  owned: ResultType;
  stack: string;
};
function ownedResult({ owned, params, matchUpsMap, neverPlayedBefore, stack }: OwnedResultArgs) {
  if (owned.error) return decorateResult({ result: owned, stack });
  const { disableScoreValidation, outcome } = params;
  const warnings = callWarnings({ params, matchUpsMap, neverPlayedBefore, disableScoreValidation, outcome });
  return decorateResult({ result: warnings.length ? { ...owned, warnings } : owned, stack });
}

/**
 * the declines `seats` lapse (each BYE removed, its seat fed again), then the call itself, in one pass over the stored
 * draw. Only this draw is copied first, and only for a call that lapses a decline; a refusal anywhere restores it in
 * place, so the refused call leaves the record as it was.
 */
function lapseThenSet(params: SetMatchUpStatusArgs, seats: DeclinedSeat[]): ResultType {
  const { tournamentRecord, drawDefinition, event } = params;
  const draw = drawDefinition as DrawDefinition;
  // the draw, the notice buffer and the modified marks as they stand: a refusal puts all three back
  const saved = makeDeepCopy(draw, false, true);
  const notices = getNoticeBuffer();
  const status = readMutationStatus();
  const tournamentIds = cycleModifiedTournamentIds();
  const topics = cycleModifiedTopics();
  const remark = () => {
    for (const tournamentId of tournamentIds ?? []) markModified(tournamentId, [...(topics ?? [])][0]);
    for (const topic of topics ?? []) markModified([...(tournamentIds ?? [])][0], topic);
  };
  const refuse = (result: ResultType) => {
    for (const key of Object.keys(draw)) delete (draw as any)[key];
    Object.assign(draw, saved);
    setNoticeBuffer(notices);
    cycleModifiedTournamentIds();
    cycleModifiedTopics();
    remark();
    restoreMutationStatus(status);
    return result;
  };
  for (const { structureId, drawPosition } of seats) {
    const removed = removeAssignment({ tournamentRecord, drawDefinition, event, structureId, drawPosition });
    if (removed.error) return refuse(removed);
  }
  lapseDeclines(draw, seats);
  const result = setMatchUpStatus({ ...params, matchUpsMap: undefined } as SetMatchUpStatusArgs);
  if (result.error) return refuse(result);
  remark();
  return result;
}
