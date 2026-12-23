import { placeRetalliedWinner } from '@Mutate/matchUps/drawPositions/placeRetalliedWinner';
import { removeDirectedParticipants } from '@Mutate/matchUps/drawPositions/removeDirectedParticipants';
import { updateTieMatchUpScore } from '@Mutate/matchUps/score/updateTieMatchUpScore';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { lastSetFormatIsTimed } from '@Query/matchUp/lastSetFormatisTimed';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { checkConnectedStructures } from './checkConnectedStructures';
import { attemptToSetWinningSide } from './attemptToSetWinningSide';
import { decorateResult } from '@Functions/global/decorateResult';
import { attemptToModifyScore } from './attemptToModifyScore';
import { unwindDualDoubleExit } from './unwindDualDoubleExit';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { isDoubleExit, isExit } from '@Validators/isExit';
import { removeDoubleExit } from './removeDoubleExit';
import { removeQualifier } from './removeQualifier';
import { rereadTargets } from './rereadTargets';
import {
  attemptToSetMatchUpStatus,
  lineTakesBackDualDirection,
  statusFallsThrough,
  type StatusRouteParams,
} from './attemptToSetMatchUpStatus';

// constants and types
import type { OutcomeContext, setMatchUpState } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  INCOMPLETE,
  IN_PROGRESS,
  SUSPENDED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';

export function noDownstreamDependencies(params: OutcomeContext) {
  const { matchUp, matchUpStatus, score, winningSide } = params;
  const stack = 'noDownStreamDependencies';

  /**
   * LEAVING a double exit means unwinding it — including for another double exit.
   *
   * This read `![DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(matchUpStatus)`, so a double -> DOUBLE
   * re-score unwound **nothing** and the previous cascade's produced exit survived on the target.
   * `doubleExitAdvancement`'s `existingExit` then read that survivor as a second exit ARRIVING —
   * a convergence — and wrote a DOUBLE exit where a single produced one belonged.
   *
   * Measured on CURTIS_CONSOLATION 16/13 `nonRandom: 20000119` (2026-09-21). Main R2P4 scored
   * `DOUBLE_DEFAULT` correctly produces `DEFAULTED` at `Main|3|2`; re-scoring it `DOUBLE_WALKOVER`
   * made `Main|3|2` a `DOUBLE_WALKOVER` while its own `sideExitProvenance` said `WALKOVER` — and
   * because a DOUBLE exit cascades where a single one does not, `Main|4|1` gained a produced exit
   * that should not exist. CLEARING first and then scoring `DOUBLE_WALKOVER` was always correct,
   * which is what identified the un-withdrawn residue as the cause rather than the new write.
   *
   * The comparison is against the status being written, so re-applying the IDENTICAL double exit
   * still unwinds nothing — that case is idempotent and `attemptToSetMatchUpStatus` short-circuits
   * it earlier anyway.
   */
  // A TEAM LINE'S DOUBLE EXIT PRODUCED NOTHING: it is written as it stands and its dual tallied without it
  // (`attemptToSetMatchUpStatus`, `onlyModifyScore`), never advanced. Leaving it has nothing to unwind, and the unwind
  // run for it walked the DUAL's targets with the line for a source: clearing a line's double exit wrote a score and
  // codes onto the next dual, which nobody had reached, and announced it (measured 2026-11-18, TEAM SINGLE_ELIMINATION
  // 4). The dual's own double exit is unwound below (`unwindDualDoubleExit`).
  const doubleExitCleanup =
    !params.isCollectionMatchUp && isDoubleExit(matchUp.matchUpStatus) && matchUpStatus !== matchUp?.matchUpStatus;
  if (doubleExitCleanup) {
    const result = removeDoubleExit(params);
    if (result.error) return decorateResult({ result, stack });
    // A double exit re-entered as the OTHER double exit is advanced again below, into the targets the unwind has just
    // changed: the BYE or produced exit it withdrew is gone from the stored draw, and the hydrated targets read before
    // the unwind still hold it. Advancing from those wrote the new exit beside a withdrawn one — a "convergence" with
    // itself (`doubleExitPropagateBye: false`, census w1 9000168, FEED_IN_CHAMPIONSHIP_TO_SF 8/7 `Consolation|1|2`) or
    // an exit stamped on a fed seat still read as a BYE (w2 9100380, MODIFIED_FEED_IN_CHAMPIONSHIP 8/5
    // `Consolation|2|2`). The targets are read again, from the draw the unwind left.
    if (isDoubleExit(matchUpStatus)) rereadTargets(params);
  }

  // the same cleanup for the DUAL this tieMatchUp belongs to, whichever branch below the line takes:
  // a line with a winner goes through `attemptToSetWinningSide` and `directParticipants`, one without
  // through `scoreModification`, and both end in `updateTieMatchUpScore` writing the dual's status
  // without ever passing through this function for the dual itself
  const dualUnwound = unwindDualDoubleExit(params);
  if (dualUnwound.error) return decorateResult({ result: dualUnwound, stack });

  // `=== DOUBLE_WALKOVER` meant "is the incoming status a double exit", and the line directly above
  // asks the same question correctly with `[DOUBLE_WALKOVER, DOUBLE_DEFAULT]` — the file
  // contradicted itself. A DOUBLE_DEFAULT reached here 1303 times over the 600-seed sweep window
  // against 3921 DOUBLE_WALKOVERs, and was treated as a score-without-winner where its sibling was
  // not.
  const scoreWithNoWinningSide = scoresWithNoWinningSide(params);

  // a shallow copy: the hydrated matchUp is read for its format and score only
  const timedTieMatchUp = params.inContextMatchUp.collectionId && lastSetFormatIsTimed({ ...params.inContextMatchUp });

  const removeScore =
    params.removeScore || (!timedTieMatchUp && ![INCOMPLETE, ABANDONED].includes(matchUpStatus || INCOMPLETE));

  const removeWinningSide =
    (!!params.isCollectionMatchUp && !!params.dualMatchUp?.winningSide && !params.projectedWinningSide) ||
    (!!matchUp.winningSide && !winningSide && !checkScoreHasValue({ score }));

  const removeDirected = (removeScore?: boolean) => {
    let connectedStructures;
    const { structure, drawDefinition, dualMatchUp, disableAutoCalc } = params;

    // disableAutoCalc means the score is being set manually; read first-class (NATIVE) with
    // fallback to the legacy `_disableAutoCalc` hydrated alias (LEGACY writeMode)
    if ((dualMatchUp?.disableAutoCalc ?? dualMatchUp?._disableAutoCalc) && disableAutoCalc !== false) {
      return attemptToModifyScore({ ...params, removeWinningSide });
    }

    const { connectedStructureIds } = checkConnectedStructures({
      drawDefinition,
      structure,
      matchUp,
    }); // only relevant to WIN_RATIO progression

    if (connectedStructureIds.length) {
      connectedStructures = true;
    }

    Object.assign(params, { removeScore });
    const result = removeDirectedParticipants(params);
    if (result.error) return result;

    // Removing a previously decided line already withdrew the old direction. Its other lines
    // can still decide the dual for the opposite side.
    const placement = placeRetalliedWinner(params, result.tieMatchUpResult?.winningSide, true);
    if (placement.error) return placement;

    if (params.removingQualifier && params.appliedPolicies?.[POLICY_TYPE_PROGRESSION]?.autoRemoveQualifiers) {
      const result = removeQualifier(params);
      if (result.error) return result;
      return { ...SUCCESS, connectedStructures, ...result };
    }

    return { ...SUCCESS, connectedStructures };
  };

  if (removeWinningSide && winningSide && params.isCollectionMatchUp) {
    // this is only possible if a TEAM dualMatchUp has an SINGLES/DOUBLES matchUp winningSide change
    return scoreModification(params);
  }

  // if matchUpStatus is being changed for a BRIDGE MATCH and the new status is CANCELLED or ABANDONED
  // then winningSide of the dualMatchUp should be changed. This boolean triggers that logic in attemptToSetWinningSide
  const triggerDualWinningSide =
    (matchUpStatus === CANCELLED || matchUpStatus === ABANDONED) && params.dualWinningSideChange;

  // if a matchUpStatus is provided and it is not TO_BE_PLAYED then an attempt to set matchUpStatus is valid
  const statusNotToBePlayed = matchUpStatus && matchUpStatus !== TO_BE_PLAYED;

  const propagateExitStatus = params.propagateExitStatus && isExit(matchUpStatus);

  const result = ((winningSide || triggerDualWinningSide || propagateExitStatus) && attemptToSetWinningSide(params)) ||
    (scoreWithNoWinningSide && removeDirected(removeScore)) ||
    (statusNotToBePlayed && attemptToSetMatchUpStatus(params)) ||
    (removeWinningSide && removeDirected(removeScore)) ||
    (matchUp && scoreModification({ ...params, removeScore: true })) || {
      ...SUCCESS, // unknown condition
    };

  return decorateResult({ result, stack });
}

// Non-directing statuses that should preserve their score (not treat as "remove winner")
const preserveScoreStatuses: MatchUp['matchUpStatus'][] = [IN_PROGRESS, SUSPENDED, CANCELLED, ABANDONED, INCOMPLETE];

/** a score with no winner (a line's: none projected), not a double exit and not under a status that keeps its score */
function scoresWithNoWinningSide(params: {
  matchUpStatus?: MatchUp['matchUpStatus'];
  score?: MatchUp['score'];
  winningSide?: number;
  isCollectionMatchUp?: boolean;
  projectedWinningSide?: number;
}): boolean {
  const { matchUpStatus, winningSide, score } = params;
  return (
    checkScoreHasValue({ score }) &&
    !isDoubleExit(matchUpStatus) &&
    !preserveScoreStatuses.includes(matchUpStatus) &&
    ((params.isCollectionMatchUp && !params.projectedWinningSide) || !winningSide)
  );
}

/**
 * Whether the dispatch above sends the call to `removeDirectedParticipants`: its second arm, a score with no winner
 * that `attemptToSetWinningSide` does not take first (no winner, no dual trigger, no exit to propagate) and that manual
 * scoring (the dual's auto-calc disabled) does not send to `attemptToModifyScore`. The arm after the status route
 * (`removeWinningSide`) needs a stored winner, which a matchUp holding no drawPositions never has. `setMatchUpState`
 * asks this before the dual's writes, for § 2 row 24's removal clause.
 */
export function removesDirected(
  params: Parameters<typeof scoresWithNoWinningSide>[0] & {
    dualMatchUp?: MatchUp & { _disableAutoCalc?: boolean };
    disableAutoCalc?: boolean;
    dualWinningSideChange?: boolean;
    propagateExitStatus?: boolean;
  },
): boolean {
  const { matchUpStatus, winningSide, dualMatchUp, disableAutoCalc } = params;
  const manual = (dualMatchUp?.disableAutoCalc ?? dualMatchUp?._disableAutoCalc) && disableAutoCalc !== false;
  const triggerDualWinningSide =
    ([CANCELLED, ABANDONED] as MatchUp['matchUpStatus'][]).includes(matchUpStatus) && params.dualWinningSideChange;
  const propagateExitStatus = params.propagateExitStatus && isExit(matchUpStatus);
  return !manual && !winningSide && !triggerDualWinningSide && !propagateExitStatus && scoresWithNoWinningSide(params);
}

/**
 * Whether the dispatch above sends the call to `attemptToSetMatchUpStatus` and that function refuses it at its
 * fallthrough (`statusFallsThrough`): no winner, no dual trigger, no exit to carry, no score that is a removal's, and a
 * status named that no route accepts. `setMatchUpState` asks this before a TEAM dual's own writes (item 3).
 */
export function refusesStatusRoute(
  params: StatusRouteParams & { winningSide?: number; dualWinningSideChange?: boolean },
): boolean {
  const { matchUpStatus, winningSide } = params;
  const triggerDualWinningSide =
    (matchUpStatus === CANCELLED || matchUpStatus === ABANDONED) && params.dualWinningSideChange;
  const propagateExitStatus = params.propagateExitStatus && isExit(matchUpStatus);
  if (winningSide || triggerDualWinningSide || propagateExitStatus || scoresWithNoWinningSide(params)) return false;
  return !!matchUpStatus && matchUpStatus !== TO_BE_PLAYED && statusFallsThrough(params);
}

function scoreModification(
  params: Parameters<typeof setMatchUpState>[0] & { matchUp: MatchUp } & (
      { isCollectionMatchUp: true; matchUpTieId: string } | { isCollectionMatchUp?: false }
    ),
) {
  const stack = 'ndd:scoreModification';
  // a dual scored by hand keeps what it directed: it is not retallied
  if (lineTakesBackDualDirection(params)) {
    const result = removeDirectedParticipants(params);
    if (result.error) return result;
  }

  // A line written with a winner and no status is COMPLETED, as on every other route. Without this, a line
  // re-scored under a decided dual whose decision it undoes ended IN_PROGRESS WITH A WINNER: the removal
  // above writes it TO_BE_PLAYED with the new score, which the in-progress rule turns into IN_PROGRESS,
  // and this write added the winner without a status. Found by the v2 outcome pipeline's differential
  // mode, 2026-10-02; pinned by `lineWithAWinnerIsCompleted.test.ts`.
  const matchUpStatus = params.matchUpStatus ?? (params.winningSide ? COMPLETED : undefined);
  const result = modifyMatchUpScore({ ...params, matchUpStatus, context: stack });
  // a failed line write is the answer: the dual is not retallied over it
  if (result.error) return decorateResult({ result, stack });

  // recalculate dualMatchUp score if isCollectionMatchUp
  if (params.isCollectionMatchUp) {
    const { matchUpTieId, drawDefinition, event, matchUpsMap } = params;
    const tieResult = updateTieMatchUpScore({
      keepsDecision: params.keepsDualDecision,
      clearsLine: isClearOutcome(params),
      tournamentRecord: params.tournamentRecord,
      appliedPolicies: params.appliedPolicies,
      matchUpId: matchUpTieId,
      drawDefinition,
      matchUpsMap,
      event,
    });
    // the dual's write can fail; the line's result is then that failure, not success
    if (tieResult.error) return decorateResult({ result: tieResult, stack });

    const placement = placeRetalliedWinner(params, tieResult.winningSide);
    if (placement.error) return decorateResult({ result: placement, stack });
    if (tieResult.removeWinningSide)
      pushGlobalLog({ method: 'noDownstreamDependencies', action: 'remove winningSide' });
  }

  return decorateResult({ result, stack });
}
