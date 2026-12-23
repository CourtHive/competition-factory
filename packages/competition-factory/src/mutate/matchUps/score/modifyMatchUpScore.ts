import { updateAssignmentParticipantResults } from '@Mutate/drawDefinitions/matchUpGovernor/updateAssignmentParticipantResults';
import { attributeRetainedStatusCodes, writeStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import type { CallStatusReasons, RetainedStatusCodes } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { processCompetitionMatchUp } from '@Mutate/drawDefinitions/competition/processCompetitionMatchUp';
import { clearResolvedSideExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { getCompetitionPolicy } from '@Query/drawDefinition/competition/getCompetitionPolicy';
import { clearResult, omitUnsetResultFields, removeResult } from '@Mutate/matchUps/score/clearResult';
import { rosterNeedsShaping, writeAdHocRoster } from '@Mutate/structures/adHocRoster';
import { DUAL_TALLY_FORMAT } from '@Query/matchUps/roundRobinTally/dualTallyFormat';
import { finishingOrderUpdates, getDualLines } from '@Query/matchUp/finishingOrder';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { relabelsClosedPath } from '@Mutate/matchUps/outcome/closedFinalRelabel';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { omitDerivedScore, omitExitScore } from '@Mutate/matchUps/outcome/noScoreSubmitted';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { clearsCollectionWinner } from '@Query/matchUp/checkStatusType';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { isDoubleExit, isAnyExit } from '@Validators/isExit';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { isLadder } from '@Query/drawDefinition/isLadder';
import { isAdHoc } from '@Query/drawDefinition/isAdHoc';
import { isLucky } from '@Query/drawDefinition/isLucky';
import { addNotes } from '@Mutate/base/addRemoveNotes';
import { getTopics } from '@Global/state/globalState';
import { unique } from '@Tools/arrays';
import {
  modifyDrawNotice,
  modifyMatchUpNotice,
  deferInContextMatchUp,
  deferredQuery,
  outcomeWriterIdentity,
} from '@Mutate/notifications/drawNotifications';

// types, constants and fixtures
import { MATCHUP_NOT_FOUND } from '@Constants/errorConditionConstants';
import { UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { CONTAINER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';
import type {
  DrawDefinition,
  Event,
  ItemStructure,
  MatchUp,
  MatchUpStatusUnion,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';
import {
  AWAITING_RESULT,
  completedMatchUpStatuses,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  SUSPENDED,
  DEFAULTED,
  WALKOVER,
  IN_PROGRESS,
  INCOMPLETE,
} from '@Constants/matchUpStatusConstants';

/**
 *
 * Single place where matchUp.score can be modified.
 *
 * Mutates passed matchUp object.
 * Moving forward this will be used for integrity checks and any middleware that needs to execute
 *
 */

type ModifyMatchUpScoreArgs = {
  /** The submitted status on its own source, before any advancement. */
  ownStatusWrite?: boolean;
  recordsPendingExit?: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  /** the call's own reasons, written when this is the call's matchUp (`writeStatusReasons`) */
  statusReasons?: CallStatusReasons;
  /** Before removeDirectedParticipants supplies a fallback status. */
  clearsResult?: boolean;
  /** an engine write that removes the reasons the matchUp holds (an unwind, a line written with no result) */
  clearsStatusReasons?: boolean;
  /** an engine write that keeps the reasons the matchUp holds, filtered by the result it writes */
  retainedStatusCodes?: RetainedStatusCodes;
  drawDefinition?: DrawDefinition;
  removeWinningSide?: boolean;
  // a winner corrected: the result taken off before the new one is written keeps the line's finishing order
  keepsFinishingOrder?: boolean;
  matchUpFormat?: string;
  reclosedDecider?: boolean;
  removeScore?: boolean;
  winningSide?: number;
  matchUpId: string;
  matchUp: MatchUp; // matchUp without context
  notes?: string;
  context?: any;
  event?: Event;
  score?: any;
};

function omitsEmptyScore(params: ModifyMatchUpScoreArgs, matchUp: MatchUp, own?: CallStatusReasons): boolean {
  // A downstream write can inherit the source's parameters. Only the matching call owns
  // an ordinary exit. Internal first double exits and pending awards also identify themselves.
  const firstDoubleExit =
    params.ownStatusWrite &&
    !matchUp.score &&
    matchUp.matchUpStatus === TO_BE_PLAYED &&
    isDoubleExit(params.matchUpStatus);
  if (!own && !params.recordsPendingExit && !firstDoubleExit) return omitDerivedScore(matchUp.score, params.score);
  return omitExitScore(matchUp.score, params);
}

function removesResult(params: ModifyMatchUpScoreArgs, own?: CallStatusReasons) {
  // An internal unwind names its target status directly. On the source, a
  // fallback TO_BE_PLAYED during withdrawal is not the caller's instruction.
  return own ? params.clearsResult && params.matchUpStatus === TO_BE_PLAYED : isClearOutcome(params);
}

export function modifyMatchUpScore(params: ModifyMatchUpScoreArgs) {
  const stack = 'modifyMatchUpScore';
  let matchUpFormat = params.matchUpFormat;
  let matchUp = params.matchUp; // matchUp without context
  let structure;

  const { tournamentRecord, drawDefinition, matchUpStatus, removeScore, winningSide, matchUpId, event, notes, score } =
    params;

  const appliedPolicies = resolveAppliedPolicies({
    appliedPolicies: params.appliedPolicies,
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });

  const isDualMatchUp = matchUp.matchUpType === TEAM;

  const resolvedTarget = resolveDualMatchUpTarget({
    isDualMatchUp,
    drawDefinition,
    matchUpId,
    matchUp,
    event,
  });
  if (resolvedTarget?.error) return resolvedTarget;
  if (resolvedTarget) {
    ({ matchUp, structure } = resolvedTarget);
  }

  const wasDefaulted = matchUpStatus && matchUp?.matchUpStatus === DEFAULTED && matchUpStatus !== DEFAULTED;
  // a dual's line, as it was: its finishing order in its collection follows what this write changes (v2: planner ops)
  const previousLine = matchUp?.collectionId && !params.keepsFinishingOrder ? lineSnapshot(matchUp) : undefined;

  // An empty rematch retains its new withdrawal receipt across a
  // relabel. A score reset on the way through was only temporary.
  const closure = params.reclosedDecider && matchUp.sideExitProvenance;
  // A cascade can pass the call's reasons on to another match. They identify the original source.
  const own = params.statusReasons?.matchUpId === matchUp.matchUpId ? params.statusReasons : undefined;
  const omitScore = omitsEmptyScore(params, matchUp, own);
  applyScoreAndStatus({
    // Both the withdrawal and the replacement can reset the same match.
    keepUnscored: omitScore || (!matchUp.score && relabelsClosedPath(drawDefinition, matchUp.matchUpId)),
    retained: params.retainedStatusCodes?.matchUpId === matchUp.matchUpId ? params.retainedStatusCodes : undefined,
    own,
    clearsResult: removesResult(params, own),
    clearsStatusReasons: params.clearsStatusReasons,
    removeWinningSide: params.removeWinningSide || clearsCollectionWinner(matchUp, params),
    keepsFinishingOrder: params.keepsFinishingOrder,
    matchUpStatus,
    matchUpFormat,
    removeScore,
    winningSide,
    matchUp,
    score: omitScore ? undefined : score,
  });

  if (closure) {
    matchUp.sideExitProvenance = closure;
    delete matchUp.score;
  }
  if (!structure && drawDefinition) {
    ({ structure } = findDrawMatchUp({
      drawDefinition,
      matchUpId,
      event,
    }));
  }

  applyInProgressStatus({ matchUpStatus, matchUp });

  let defaultedProcessCodes;
  if ((wasDefaulted && matchUp?.processCodes?.length) || matchUpStatus === DEFAULTED) {
    defaultedProcessCodes = appliedPolicies?.[POLICY_TYPE_SCORING]?.processCodes?.incompleteAssignmentsOnDefault;
  }

  const tallyResult: any = updateTallyIfNeeded({
    isDualMatchUp,
    tournamentRecord,
    drawDefinition,
    matchUpFormat,
    matchUpId,
    structure,
    matchUp,
    event,
  });
  if (tallyResult?.error) return decorateResult({ result: tallyResult, stack });

  // Competition policy processing — per-matchUp mode
  if (drawDefinition && matchUp.winningSide) {
    const { competitionPolicy } = getCompetitionPolicy({ tournamentRecord, drawDefinition, event });
    if (competitionPolicy?.processingGranularity === 'PER_MATCHUP') {
      processCompetitionMatchUp({ tournamentRecord, drawDefinition, matchUp, event });
    }
  }

  if (notes) {
    const result = addNotes({ element: matchUp, notes });
    if (result.error) return decorateResult({ result, stack });
  }

  const tournamentId = tournamentRecord?.tournamentId;
  // the process-codes decision reads the matchUp in context now; the notice's copy is built after the call succeeds
  const inContextMatchUp = defaultedProcessCodes
    ? getInContextMatchUp({ tournamentRecord, drawDefinition, matchUpId })
    : undefined;

  if (
    drawDefinition &&
    !outcomeWriterIdentity(drawDefinition) &&
    getTopics().topics.includes(UPDATE_INCONTEXT_MATCHUP)
  ) {
    deferInContextMatchUp({
      inContextMatchUp: deferredQuery(getInContextMatchUp, { tournamentRecord, drawDefinition, matchUpId }),
      tournamentId,
      matchUpId,
    });
  }

  applyDefaultedProcessCodes({
    defaultedProcessCodes,
    inContextMatchUp,
    matchUpStatus,
    matchUp,
  });

  // the line's own number lands before its notice; the siblings it moved are announced after it
  const movedSiblings = previousLine ? applyFinishingOrder({ drawDefinition, previousLine }) : [];

  modifyMatchUpNotice({
    eventId: event?.eventId,
    event,
    context: stack,
    drawDefinition,
    tournamentId,
    matchUp,
  });

  if (movedSiblings.length) {
    for (const sibling of movedSiblings) {
      modifyMatchUpNotice({
        eventId: event?.eventId,
        event,
        context: stack,
        drawDefinition,
        tournamentId,
        matchUp: sibling,
      });
    }
  }

  return { ...SUCCESS };
}

function lineSnapshot(matchUp: MatchUp) {
  const { matchUpId, matchUpStatus, score, orderOfFinish, collectionId, collectionPosition } = matchUp;
  return { matchUpId, matchUpStatus, score, orderOfFinish, collectionId, collectionPosition };
}

// the write's finishing-order changes in the line's collection, applied to the stored lines; the siblings it changed
type ApplyFinishingOrderArgs = { drawDefinition?: DrawDefinition; previousLine: ReturnType<typeof lineSnapshot> };
function applyFinishingOrder({ drawDefinition, previousLine }: ApplyFinishingOrderArgs): MatchUp[] {
  const { lines } = getDualLines({ drawDefinition, matchUpId: previousLine.matchUpId });
  const changed: MatchUp[] = [];
  for (const { matchUpId, orderOfFinish } of finishingOrderUpdates({ lines, previous: previousLine })) {
    const line = lines.find((candidate) => candidate.matchUpId === matchUpId);
    if (!line) continue;
    if (orderOfFinish === undefined) delete line.orderOfFinish;
    else line.orderOfFinish = orderOfFinish;
    if (matchUpId !== previousLine.matchUpId) changed.push(line);
  }
  return changed;
}

function resolveAppliedPolicies({
  appliedPolicies,
  tournamentRecord,
  drawDefinition,
  structure,
  event,
}: Pick<ModifyMatchUpScoreArgs, 'tournamentRecord' | 'drawDefinition' | 'appliedPolicies' | 'event'> & {
  structure?: Structure;
}) {
  const hasPolicies = appliedPolicies && Object.keys(appliedPolicies).length;
  if (hasPolicies) return appliedPolicies;

  return getAppliedPolicies({
    policyTypes: [POLICY_TYPE_SCORING],
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  })?.appliedPolicies;
}

function resolveDualMatchUpTarget({
  isDualMatchUp,
  drawDefinition,
  matchUpId,
  matchUp,
  event,
}: Pick<ModifyMatchUpScoreArgs, 'drawDefinition' | 'matchUp' | 'matchUpId' | 'event'> & { isDualMatchUp: boolean }) {
  if (isDualMatchUp && drawDefinition) {
    if (matchUpId && matchUp.matchUpId !== matchUpId) {
      const findResult = findDrawMatchUp({
        drawDefinition,
        matchUpId,
        event,
      });
      if (!findResult.matchUp) return { error: MATCHUP_NOT_FOUND };
      return { matchUp: findResult.matchUp, structure: findResult.structure };
    }
    return undefined;
  }

  return undefined;
}

function applyScoreAndStatus({
  keepUnscored,
  clearsResult,
  keepsFinishingOrder,
  clearsStatusReasons,
  removeWinningSide,
  retained,
  own,
  matchUpStatus,
  matchUpFormat,
  removeScore,
  winningSide,
  matchUp,
  score,
}: Pick<
  ModifyMatchUpScoreArgs,
  | 'matchUp'
  | 'matchUpStatus'
  | 'matchUpFormat'
  | 'removeScore'
  | 'winningSide'
  | 'keepsFinishingOrder'
  | 'clearsResult'
  | 'clearsStatusReasons'
> & {
  keepUnscored: boolean;
  own?: CallStatusReasons;
  retained?: RetainedStatusCodes;
  removeWinningSide: boolean;
  score?: MatchUp['score'];
}) {
  const walkoverStatuses = new Set([WALKOVER, DOUBLE_WALKOVER]);
  if (clearsResult) {
    removeResult(matchUp, !!own);
  } else if ((matchUpStatus && walkoverStatuses.has(matchUpStatus)) || removeScore) {
    // `toBePlayed` is the UNWOUND-matchUp fixture, so it blanks `sideExitProvenance` along with the
    // score. Here it is being used to clear the SCORE — a walkover has none — while the very next
    // lines set an exit status on the same matchUp. Letting the reset take the provenance with it
    // makes the field depend on which exit status is being written: the set above covers WALKOVER
    // and DOUBLE_WALKOVER but not DEFAULTED or DOUBLE_DEFAULT, so a walkover loses its provenance
    // while an otherwise identical default keeps it.
    //
    // WHAT THIS IS ACTUALLY LOAD-BEARING FOR — measured 2026-09-19 by REVERTING it on `dev` after
    // the unwind was corrected (#4935), which is the only way to find out.
    //
    // The asymmetry above was originally reported by `doubleExitStatusParity` for
    // FIRST_ROUND_LOSER_CONSOLATION 16/16. **That test now passes WITHOUT this rescue** — 108/108 —
    // because the corrected unwind retains the provenance the reset used to destroy. So the reason
    // recorded when this landed is no longer the reason it has to stay.
    //
    // What breaks without it is REFUSALS. Five assertions across four files stop being able to
    // score a matchUp at all — `byeAdvancesIntoPendingDoubleExit`, `onwardLoserPlacementsRemoved`
    // (explicitly `ERR_UNCHANGED_CANNOT_CHANGE_WINNING_SIDE`), `pendingDoubleExitNotActive` x2 and
    // `swapOriginStructure` — each asserting `result.error` is undefined and each getting an error.
    // Provenance lost here makes a produced exit unrecognisable to the downstream guards
    // (`isActiveDownstream`, `hasPropagatedExitDownstream`), which then refuse a mutation a director
    // is entitled to make. That is the load. Do not remove this on the strength of the parity test
    // passing.
    // BYE IS RESCUED TOO, because the guard on the very next line already decided that question
    // the other way. `clearResolvedSideExitProvenance` excludes BYE from clearing ON PURPOSE — the
    // rule that a BYE is never won and that in both cases the BYE remains a BYE, applied to the
    // record rather than the status — while `isAnyExit` excludes BYE, so this rescue destroyed exactly
    // what that one protects. Two adjacent guards disagreeing about one status.
    //
    // It matters because the propagation writers reach here with `matchUpStatus: holdsBye ? BYE : EXIT`.
    const survivingProvenance = own || isAnyExit(matchUpStatus) ? matchUp.sideExitProvenance : undefined;
    // A matchUp-level `matchUpFormat` SURVIVES the blank: the format is a property
    // of the match, not of its result. The fixture carries `matchUpFormat: undefined` because it is
    // the unwound-matchUp shape, and until this line a clear erased a format a director had set on
    // one match. Measured by the corpus on real records before it was decided.
    const survivingFormat = matchUp.matchUpFormat;
    clearResult(matchUp, keepUnscored);
    if (survivingProvenance) matchUp.sideExitProvenance = survivingProvenance;
    if (survivingFormat) matchUp.matchUpFormat = survivingFormat;
  } else if (score) {
    matchUp.score = score;
  } else if (keepUnscored) {
    omitUnsetResultFields(matchUp);
  }

  if (matchUpStatus) matchUp.matchUpStatus = matchUpStatus;
  // a matchUp that is no longer complete has no place in its cohort's order of finish (`setOrderOfFinish`); v2 clears
  // it in the same writes (outcome/ops.ts)
  if (
    !keepsFinishingOrder &&
    !(completedMatchUpStatuses as readonly (typeof matchUp.matchUpStatus)[]).includes(matchUp.matchUpStatus)
  )
    delete matchUp.orderOfFinish;
  if (matchUpFormat) matchUp.matchUpFormat = matchUpFormat;
  /**
   * THE REASONS A WRITE KEEPS. A call's own reasons are written on its matchUp once the winner is
   * (`writeStatusReasons`, below). An engine write on another matchUp either removes the reasons it held
   * (`clearsStatusReasons`: the result they described is gone) or keeps those that still describe the result it
   * writes (`retainedStatusCodes`), plus a reason a propagation carries with the arriving side. A write that says
   * neither leaves them as they are.
   */
  if (!own && retained) {
    const attributed = attributeRetainedStatusCodes({
      // the write below removes a stale winner, so a double exit does not read one here
      winningSide: removeWinningSide ? undefined : (winningSide ?? matchUp.winningSide),
      matchUpStatus: matchUpStatus ?? matchUp.matchUpStatus,
      carried: retained.sideStatusCodes,
      matchUp,
    });
    if (attributed.matchUpStatusCode) matchUp.matchUpStatusCode = attributed.matchUpStatusCode;
    else delete matchUp.matchUpStatusCode;
    if (attributed.sideStatusCodes) matchUp.sideStatusCodes = attributed.sideStatusCodes;
    else delete matchUp.sideStatusCodes;
  } else if (!own && clearsStatusReasons) {
    delete matchUp.matchUpStatusCode;
    delete matchUp.sideStatusCodes;
  }
  clearResolvedSideExitProvenance(matchUp, !!own);
  if (winningSide) matchUp.winningSide = winningSide;
  if (removeWinningSide) delete matchUp.winningSide;
  if (own) writeStatusReasons(matchUp, own);
}

function applyInProgressStatus({ matchUpStatus, matchUp }: Pick<ModifyMatchUpScoreArgs, 'matchUpStatus' | 'matchUp'>) {
  const nonProgressStatuses = new Set([AWAITING_RESULT, SUSPENDED, INCOMPLETE]);
  if (
    matchUpStatus &&
    !matchUp.winningSide &&
    checkScoreHasValue(matchUp) &&
    !completedMatchUpStatuses.includes(matchUpStatus) &&
    !nonProgressStatuses.has(matchUpStatus)
  ) {
    matchUp.matchUpStatus = IN_PROGRESS;
  }
}

/**
 * A DUAL THAT KEEPS ITS DECISION IS STILL TALLIED. A line written under a dual decided by its own exit or call
 * (`dualKeepsOwnDecision`) leaves the dual as it stands, so the dual's own write, and the tally that follows it, never
 * ran: a changed or cleared line left its round robin or ad hoc tally as it was (found by randomized testing)
 */
type RetallyDualArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
};
export function retallyDual({
  tournamentRecord,
  drawDefinition,
  matchUp,
  structure,
  event,
}: RetallyDualArgs): ResultType {
  const result = updateTallyIfNeeded({
    matchUpId: matchUp.matchUpId,
    matchUpFormat: undefined,
    isDualMatchUp: true,
    tournamentRecord,
    drawDefinition,
    structure,
    matchUp,
    event,
  });
  if (result && 'error' in result && result.error) return { error: result.error };
  return { ...SUCCESS };
}

/**
 * The refusal a dual's tally would return, asked before anything is written: a dual's score is written first and its
 * round robin or ad hoc tally after it, and a tally that refuses (a stored group holding no positionAssignments, a
 * matchUp hydration cannot validate) refused after the dual had changed. Reads only; undefined when the tally would
 * succeed or there is none.
 */
export function dualTallyRefusal(args: RetallyDualArgs): ResultType | undefined {
  const { matchUp } = args;
  const result = updateTallyIfNeeded({
    ...args,
    matchUpId: matchUp.matchUpId,
    matchUpFormat: undefined,
    isDualMatchUp: true,
    validateOnly: true,
  });
  return result && 'error' in result && result.error ? { error: result.error } : undefined;
}

function updateTallyIfNeeded({
  validateOnly,
  isDualMatchUp,
  tournamentRecord,
  drawDefinition,
  matchUpFormat,
  matchUpId,
  structure,
  matchUp,
  event,
}: Pick<
  ModifyMatchUpScoreArgs,
  'tournamentRecord' | 'drawDefinition' | 'matchUp' | 'matchUpId' | 'matchUpFormat' | 'event'
> & { isDualMatchUp: boolean; structure?: Structure; validateOnly?: boolean }) {
  if (matchUp.collectionId) return undefined;
  // A LADDER's positionAssignments are its standing, not an AD_HOC roster: a score never rewrites or tallies them,
  // and the standing moves only through `applyLadderMovement`
  if (isLadder(drawDefinition?.drawType)) return undefined;

  const isRoundRobin = structure?.structureType === CONTAINER;
  const isAdHocStructure = isAdHoc({ structure });

  if (!isLucky({ drawDefinition, structure }) && !isAdHocStructure && !isRoundRobin) return undefined;

  const resolvedFormat = isDualMatchUp
    ? DUAL_TALLY_FORMAT
    : (matchUpFormat ??
      matchUp.matchUpFormat ??
      structure?.matchUpFormat ??
      drawDefinition?.matchUpFormat ??
      event?.matchUpFormat);

  const matchUpFilters = isDualMatchUp ? { matchUpTypes: [TEAM] } : undefined;
  const tallyStructure = (
    isRoundRobin
      ? structure.structures.find((itemStructure) => {
          // a group's matchUps array is optional
          return (itemStructure as ItemStructure)?.matchUps?.find((m) => m.matchUpId === matchUpId);
        }) || structure // eslint-disable-line @typescript-eslint/prefer-nullish-coalescing -- preserve the stored group fallback
      : structure
  ) as Structure & Pick<ItemStructure, 'positionAssignments'>;

  // A GROUP INHERITS ITS CONTAINER'S FORMAT. Hydrated out of its container, a group matchUp storing no format of its
  // own fell past the container to the draw's, so where the two differ (record soak 2026-11-18, class D8) its sets were
  // annotated under another format than every other read gives them (whole-draw hydration, the structural index), and a
  // match tiebreak the container's format decides the match by was credited no game
  const inheriting =
    isRoundRobin && tallyStructure !== structure && !tallyStructure.matchUpFormat && structure.matchUpFormat
      ? { ...tallyStructure, matchUpFormat: structure.matchUpFormat }
      : tallyStructure;

  const { matchUps } = getAllStructureMatchUps({
    structure: inheriting,
    afterRecoveryTimes: false,
    tournamentRecord,
    inContext: true,
    matchUpFilters,
    drawDefinition,
    event,
  });

  // A ROSTER STORED BEFORE 8.0.0 is brought into shape by its first score or clear: the roster write, which tallies it
  if (isAdHocStructure && rosterNeedsShaping({ drawDefinition, structure: tallyStructure })) {
    if (validateOnly) return { matchUpFormat: resolvedFormat };
    writeAdHocRoster({ tournamentRecord, drawDefinition, structure: tallyStructure, event } as Parameters<
      typeof writeAdHocRoster
    >[0]);
    modifyDrawNotice({ drawDefinition, structureIds: [tallyStructure.structureId] } as Parameters<
      typeof modifyDrawNotice
    >[0]);
    return { matchUpFormat: resolvedFormat };
  }

  // AN AD HOC STRUCTURE'S LIST IS ITS ROSTER: a score tallies the entries it holds, every entrant among them, and never
  // adds, removes or reorders one (`isAdHocRoster`). A stored structure holding no list has nothing to tally
  if (isAdHocStructure && !tallyStructure.positionAssignments) return { matchUpFormat: resolvedFormat };
  const result = updateAssignmentParticipantResults({
    tallyEveryEntrant: isAdHocStructure,
    positionAssignments: tallyStructure.positionAssignments,
    matchUpFormat: resolvedFormat,
    validateOnly,
    tournamentRecord,
    drawDefinition,
    matchUps,
    event,
  } as Parameters<typeof updateAssignmentParticipantResults>[0]);

  if (result.error) return result;
  return { matchUpFormat: resolvedFormat };
}

export function getInContextMatchUp({
  tournamentRecord,
  drawDefinition,
  matchUpId,
}: Pick<ModifyMatchUpScoreArgs, 'tournamentRecord' | 'drawDefinition' | 'matchUpId'>) {
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  if (!matchUpsMap) return undefined;

  return getAllDrawMatchUps({
    matchUpFilters: { matchUpIds: [matchUpId] },
    nextMatchUps: true,
    tournamentRecord,
    inContext: true,
    drawDefinition,
    matchUpsMap,
  }).matchUps?.[0];
}

function applyDefaultedProcessCodes({
  defaultedProcessCodes,
  inContextMatchUp,
  matchUpStatus,
  matchUp,
}: Pick<ModifyMatchUpScoreArgs, 'matchUp' | 'matchUpStatus'> & {
  defaultedProcessCodes?: string[];
  inContextMatchUp?: HydratedMatchUp;
}) {
  if (!Array.isArray(defaultedProcessCodes) || !inContextMatchUp) return;
  if (inContextMatchUp.sides?.every(({ participantId }) => participantId)) return;

  if (matchUpStatus === DEFAULTED) {
    matchUp.processCodes = unique([...(matchUp.processCodes ?? []), ...defaultedProcessCodes]);
  } else {
    for (const processCode of defaultedProcessCodes ?? []) {
      // an imported default may lack the code: never splice(-1), which removes an unrelated last code
      const codeIndex = processCode ? (matchUp?.processCodes?.lastIndexOf(processCode) ?? -1) : -1;
      if (codeIndex >= 0) matchUp?.processCodes?.splice(codeIndex, 1);
    }
  }
}
