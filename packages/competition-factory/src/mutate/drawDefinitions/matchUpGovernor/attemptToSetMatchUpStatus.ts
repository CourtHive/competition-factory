import { attemptToSetMatchUpStatusBYE } from '@Mutate/matchUps/matchUpStatus/attemptToSetMatchUpStatusBYE';
import { doubleExitAdvancement } from '@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement';
import { removeDirectedParticipants } from '@Mutate/matchUps/drawPositions/removeDirectedParticipants';
import { isDirectingMatchUpStatus, isNonDirectingMatchUpStatus } from '@Query/matchUp/checkStatusType';
import { placeRetalliedWinner } from '@Mutate/matchUps/drawPositions/placeRetalliedWinner';
import { updateTieMatchUpScore } from '@Mutate/matchUps/score/updateTieMatchUpScore';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { isDoubleExit as isDoubleExitStatus } from '@Validators/isExit';
import { decorateResult } from '@Functions/global/decorateResult';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { rereadTargets } from './rereadTargets';

// constants and types
import { BYE, CANCELLED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { OutcomeContext } from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import type { MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import {
  INVALID_MATCHUP_STATUS,
  MISSING_MATCHUP_ID,
  UNRECOGNIZED_MATCHUP_STATUS,
} from '@Constants/errorConditionConstants';

/** what the status dispatch reads to choose its route */
export type StatusRouteParams = {
  inContextDrawMatchUps: HydratedMatchUp[];
  propagateExitStatus?: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  matchUpTieId?: string;
  matchUp: MatchUp;
};

/** a dual in a round robin: its status is written as it stands (`scoreModification`) */
const isTeamRoundRobinContext = ({ matchUp, inContextDrawMatchUps }: StatusRouteParams): boolean =>
  !!(
    matchUp.tieMatchUps &&
    !matchUp.roundPosition &&
    inContextDrawMatchUps.find((icdm) => icdm.matchUpId === matchUp.matchUpId)?.containerStructureId
  );

/**
 * Whether the dispatch below ends at its fallthrough (§ 3's `refused`, § 2 row 6): a directing status no route accepts
 * as it is named, an exit with no winner that is not carried. Nothing is written on the way there, so a caller with
 * writes of its own to make first (`setMatchUpState`'s TEAM sides) asks this before it makes them.
 */
export function statusFallsThrough(params: StatusRouteParams): boolean {
  const { matchUpStatus, matchUp } = params;
  if (!matchUpStatus) return false;
  if (!isDirectingMatchUpStatus({ matchUpStatus }) || isNonDirectingMatchUpStatus({ matchUpStatus })) return false;
  if (params.matchUpTieId || matchUp.winningSide || matchUpStatus === BYE) return false;
  if (isDoubleExitStatus(matchUpStatus)) return false;
  return !isTeamRoundRobinContext(params) && !params.propagateExitStatus;
}

export function attemptToSetMatchUpStatus(params: OutcomeContext) {
  const { tournamentRecord, drawDefinition, matchUpStatus, structure, matchUp, event } = params;

  const teamRoundRobinContext = isTeamRoundRobinContext(params);

  const stack = 'attemptToSetMatchUpStatus';

  const isBYE = matchUpStatus === BYE;
  const existingWinningSide = matchUp.winningSide;
  const isDoubleExit = isDoubleExitStatus(matchUpStatus);

  const directing = isDirectingMatchUpStatus({ matchUpStatus });
  const nonDirecting = !!matchUpStatus && isNonDirectingMatchUpStatus({ matchUpStatus });
  const unrecognized = !directing && !nonDirecting;

  // if matchUpTieId present a TEAM matchUp is being modified...
  const onlyModifyScore = params.matchUpTieId || (existingWinningSide && directing && !isDoubleExit);

  const changeCompletedToDoubleExit = existingWinningSide && isDoubleExit;

  /**
   * Asking for the state a matchUp is already in is SATISFIED, not repeated.
   *
   * Without this, a second identical double-exit call re-runs the whole cascade, and the cascade
   * reads its own earlier work as someone else's: `conditionallyAdvanceDrawPosition` treats an
   * exit already sitting on the winner target as evidence that a SECOND source exited into it
   * (`existingExit`), escalates the produced WALKOVER to a DOUBLE_WALKOVER, and cascades a round
   * further. Both calls report success, so a client retry or a double-click corrupts the draw
   * progressively and silently.
   *
   * Scoped narrowly and deliberately:
   *  - only when the requested status EQUALS the current one, so DOUBLE_WALKOVER -> DOUBLE_DEFAULT
   *    is still a change and still propagates;
   *  - only for double exits, which carry no score and no winningSide, so there is nothing else
   *    the caller could be asking to modify;
   *  - it does NOT fix `existingExit`, which remains correct for two genuinely distinct sources
   *    exiting into one target.
   *
   * This does remove re-application as an accidental repair for a draw whose status was set but
   * whose advancement is missing. That state is already reported by getDrawInconsistencies
   * (WINNER_NOT_ADVANCED / DROPPED_PROGRESSION); repairing it should be a deliberate operation,
   * not a side effect of sending the same request twice.
   */
  const alreadyInRequestedDoubleExit = isDoubleExit && matchUp.matchUpStatus === matchUpStatus && !existingWinningSide;

  pushGlobalLog({
    method: stack,
    newline: true,
    color: 'brightyellow',
    keyColors: { matchUpStatus: 'brightcyan', matchUpId: 'brightmagenta' },
    matchUpId: matchUp.matchUpId,
    matchUpStatus,
    existingStatus: matchUp.matchUpStatus,
    existingWinningSide,
    isDoubleExit,
    isBYE,
    directing,
    nonDirecting,
    unrecognized,
    onlyModifyScore,
    changeCompletedToDoubleExit,
    propagateExitStatus: params.propagateExitStatus,
    teamRoundRobinContext,
  });

  const clearScore = () =>
    modifyMatchUpScore({
      ...params,
      removeScore: matchUpStatus === CANCELLED || matchUpStatus === WALKOVER,
      matchUpStatus: matchUpStatus || TO_BE_PLAYED,
    });

  const route =
    (unrecognized && 'unrecognized') ||
    (alreadyInRequestedDoubleExit && 'alreadyInRequestedDoubleExit_noop') ||
    (onlyModifyScore && 'onlyModifyScore') ||
    (changeCompletedToDoubleExit && 'changeCompletedToDoubleExit') ||
    (existingWinningSide && 'existingWinningSide_removeDirected') ||
    (nonDirecting && 'nonDirecting_clearScore') ||
    (isBYE && 'isBYE') ||
    (!directing && 'notDirecting_error') ||
    (isDoubleExit && 'isDoubleExit_modifyAndAdvance') ||
    (teamRoundRobinContext && 'teamRoundRobinContext') ||
    ((params.propagateExitStatus || params.recordsPendingExit) && 'propagateExitStatus') ||
    'fallthrough_error';

  pushGlobalLog({
    method: stack,
    color: 'brightgreen',
    keyColors: { route: 'brightcyan' },
    route,
    matchUpId: matchUp.matchUpId,
  });

  return (
    (unrecognized && { error: UNRECOGNIZED_MATCHUP_STATUS }) ||
    (alreadyInRequestedDoubleExit && { ...SUCCESS }) ||
    (onlyModifyScore && scoreModification(params)) ||
    (changeCompletedToDoubleExit && removeWinningSideAndSetDoubleExit(params)) ||
    (existingWinningSide && removeDirectedParticipants(params)) ||
    (nonDirecting && clearScore()) ||
    (isBYE &&
      attemptToSetMatchUpStatusBYE({
        tournamentRecord,
        drawDefinition,
        structure,
        matchUp,
        event,
      })) ||
    (!directing && { error: UNRECOGNIZED_MATCHUP_STATUS }) ||
    (isDoubleExit && modifyScoreAndAdvanceDoubleExit(params)) ||
    (teamRoundRobinContext && scoreModification(params)) ||
    // a single exit recorded or carried beside a seat nobody holds yet is written pending: no winner, nothing directed
    ((params.propagateExitStatus || params.recordsPendingExit) && scoreModification(params)) ||
    decorateResult({
      result: { error: INVALID_MATCHUP_STATUS, info: 'matchUpStatus: ' + matchUpStatus },
      stack,
    })
  );
}

type DoubleExitScoreParams = OutcomeContext & Parameters<typeof doubleExitAdvancement>[0];

function removeWinningSideAndSetDoubleExit(params: DoubleExitScoreParams) {
  const result = removeDirectedParticipants(params);
  if (result.error) return result;
  // the removal withdrew what the decided result directed; the advancement writes into the draw it left
  rereadTargets(params);
  return doubleExitAdvancement(params);
}

function modifyScoreAndAdvanceDoubleExit(params: DoubleExitScoreParams) {
  const result = scoreModification({ ...params, removeScore: true });
  if (result.error) return result;
  return doubleExitAdvancement(params);
}

/**
 * Whether a line written with no winner of its own takes back what its dual directed before the dual is retallied: the
 * dual holds a winner and the tally, with the line, projects none. NOT for a dual scored by hand (`disableAutoCalc`, the
 * stored flag): it is not retallied (`updateTieMatchUpScore` returns it as it stands), so it keeps its winner, and the
 * winner keeps its seat in the next dual. Asked by both of the line's score writes (`scoreModification` here and in
 * `noDownstreamDependencies`).
 *
 * This route's copy did not ask the dual's flag: a line of a dual scored by hand given a status with no winner (a double
 * exit, IN_PROGRESS, SUSPENDED, DEAD_RUBBER) took the dual's winner back out of the next dual and left the dual decided,
 * which `getDrawInconsistencies` reports as WINNER_NOT_ADVANCED (and STALLED_POSITION where the next dual held a
 * result). Present on 7.51.0.
 */
export function lineTakesBackDualDirection(
  params: Pick<OutcomeContext, 'isCollectionMatchUp' | 'dualMatchUp' | 'projectedWinningSide' | 'autoCalcDisabled'>,
): boolean {
  return (
    !!params.isCollectionMatchUp &&
    !!params.dualMatchUp?.winningSide &&
    !params.projectedWinningSide &&
    !params.autoCalcDisabled
  );
}

function scoreModification(params: OutcomeContext) {
  const stack = 'scoreModification';

  if (lineTakesBackDualDirection(params)) {
    const result = removeDirectedParticipants(params);
    if (result.error) return decorateResult({ result, stack });
  }
  const isCollectionMatchUp = Boolean(params.matchUp.collectionId);
  const result = modifyMatchUpScore({ ...params, ownStatusWrite: true, context: stack });
  // a failed line write is the answer: the dual is not retallied over it
  if (result.error) return decorateResult({ result, stack });

  // recalculate dualMatchUp score if isCollectionMatchUp
  if (isCollectionMatchUp) {
    const { matchUpTieId, drawDefinition, matchUpsMap } = params;
    // a line is read hydrated with its dual's id: without one there is no dual to tally, as `findDrawMatchUp` answers
    if (!matchUpTieId) return decorateResult({ result: { error: MISSING_MATCHUP_ID }, stack });
    const tieMatchUpResult = updateTieMatchUpScore({
      keepsDecision: params.keepsDualDecision,
      clearsLine: isClearOutcome(params),
      tournamentRecord: params.tournamentRecord,
      appliedPolicies: params.appliedPolicies,
      matchUpId: matchUpTieId,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
    if (tieMatchUpResult.error) {
      return decorateResult({ result: tieMatchUpResult, stack });
    }
    const placement = placeRetalliedWinner(params, tieMatchUpResult.winningSide);
    if (placement.error) return decorateResult({ result: placement, stack });
    Object.assign(result, { tieMatchUpResult });
  }

  return decorateResult({ result, stack });
}
