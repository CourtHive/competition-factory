import { generateTieMatchUpScore } from '@Query/matchUp/tieMatchUpScore/generateTieMatchUpScore';
import { resolveTieScoreSource } from '@Query/hierarchical/tieFormats/resolveTieScoreSource';
import { dualTallyRefusal, modifyMatchUpScore, retallyDual } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { ensureSideLineUps } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { isPropagatedExit } from '@Helpers/drawTopology/sideExitProvenance';
import { isDrawnDual } from '@Query/matchUp/tieMatchUpScore/isDrawnDual';
import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';
import { findTournamentId } from '@Acquire/findTournamentId';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { isExit } from '@Validators/isExit';

// constants and types
import { COMPLETED, completedMatchUpStatuses, IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { PolicyDefinitions, TournamentRecords, MatchUpsMap } from '@Types/factoryTypes';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  ErrorType,
  INVALID_MATCHUP,
  MATCHUP_NOT_FOUND,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import {
  DrawDefinition,
  Event,
  MatchUp,
  MatchUpStatusUnion,
  Score,
  Structure,
  TieScoreSourceEnum,
  Tournament,
} from '@Types/tournamentTypes';

type UpdateTieMatchUpScoreArgs = {
  tournamentRecords?: TournamentRecords;
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  exitWhenNoValues?: boolean;
  matchUpsMap?: MatchUpsMap;
  matchUpStatus?: MatchUpStatusUnion;
  tournamentId?: string;
  removeScore?: boolean;
  /** the dual was decided by its own exit or call, and the line write leaves its lines projecting no winner */
  keepsDecision?: boolean;
  matchUpId: string;
  event?: Event;
};
export function updateTieMatchUpScore(params: UpdateTieMatchUpScoreArgs): {
  removeWinningSide?: boolean;
  tieFormatRemoved?: boolean;
  winningSide?: number;
  error?: ErrorType;
  success?: boolean;
  score?: Score;
} {
  const { exitWhenNoValues, drawDefinition, matchUpStatus, removeScore, matchUpsMap, matchUpId, event } = params;

  const tournamentRecords =
    params.tournamentRecords ??
    (params.tournamentRecord && {
      [params.tournamentRecord?.tournamentId]: params.tournamentRecord,
    }) ??
    {};

  const found = resolveTournamentId({ ...params, tournamentRecords });
  if (found.error) return found;
  const { tournamentId } = found;
  const tournamentRecord = tournamentId && tournamentRecords[tournamentId];
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const result = findDrawMatchUp({ drawDefinition, event, matchUpId });
  if (result.error) return result;
  if (!result.matchUp) return { error: MATCHUP_NOT_FOUND };

  const { matchUp, structure } = result;

  const { disableAutoCalc, scoreIsReported, refusal } = preflightDual({
    tournamentRecord,
    drawDefinition,
    removeScore,
    structure,
    matchUp,
    event,
  });
  if (refusal) return refusal;

  ensureSideLineUps({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    dualMatchUp: matchUp,
    drawDefinition,
    event,
  });

  if (disableAutoCalc || scoreIsReported) {
    if (!removeScore) {
      return { ...SUCCESS, score: matchUp.score };
    } else if (disableAutoCalc) {
      // removing the score re-opens the tie to derivation; a REPORTED tieFormat carries no per-matchUp
      // state to clear, and its empty lines derive an empty score, which is the removal
      setFirstClassOrExtension({
        element: matchUp,
        attribute: 'disableAutoCalc',
        name: DISABLE_AUTO_CALC,
        value: undefined,
      });
    }
  }

  const tieFormat = resolveTieFormat({
    drawDefinition,
    structure,
    matchUp,
    event,
  })?.tieFormat;

  const heldTieFormat = matchUp.tieFormat;
  matchUp.tieFormat = copyTieFormat(tieFormat);

  const scoreResult = generateTieMatchUpScore({
    drawDefinition,
    matchUpsMap,
    structure,
    matchUp,
    event,
  });

  const { winningSide, set, scoreStringSide1, scoreStringSide2 } = scoreResult;

  // A DUAL HOLDING AN EXIT THE CASCADE PUT THERE, PENDING, KEEPS IT AS ITS LINES ARE PLAYED. A double exit's produced
  // walkover (or a carried exit) stands on the dual with no winner until somebody arrives, and its provenance says where
  // it came from. Tallied afresh from lines that decide nothing, the dual was written to be played and the provenance
  // cleared, while the double exit that produced it still stood: an arrival later went on past a dual left to be played
  // (2026-11-19, TEAM SINGLE_ELIMINATION 8/7 LAVER_CUP, walk seed 39; the line-level neighbour of a dual scored by hand,
  // `unwindDualDoubleExit`). The dual keeps its exit until its lines decide it.
  if (keepsPendingCascadeExit(matchUp, winningSide, heldTieFormat)) {
    return keptDual({ tournamentRecord, drawDefinition, structure, matchUp, event });
  }

  // A DUAL DECIDED BY ITS OWN EXIT OR ITS OWN CALL KEEPS ITS WINNER WHILE ITS LINES PROJECT NONE (class 4;
  // `dualKeepsOwnDecision`). Tallied afresh, it was un-decided by its first line: its winner taken back out of
  // the next dual and the result there reset. It stands as it is until its lines name a winner of their own.
  if (params.keepsDecision && !winningSide) {
    restoreTieFormat(matchUp, heldTieFormat);
    return keptDual({ tournamentRecord, drawDefinition, structure, matchUp, event });
  }

  const setHasValue = set?.side1Score || set?.side2Score;
  if (exitWhenNoValues && !matchUp.score && !setHasValue) {
    return { ...SUCCESS };
  }

  const scoreObject = {
    scoreStringSide1,
    scoreStringSide2,
    sets: set ? [set] : [],
  };

  const hasWinner = winningSide && [1, 2].includes(winningSide);
  // a round robin tie whose lines all finished level is a draw: COMPLETED, no winner (`isDrawnDual`)
  const drawn = isDrawnDual({ tieMatchUps: matchUp.tieMatchUps, winningSide, structure, set });
  const newMatchUpStatus =
    ((hasWinner || drawn) && COMPLETED) ||
    (isActiveMatchUp({
      matchUpStatus: matchUpStatus ?? matchUp.matchUpStatus,
      tieMatchUps: matchUp.tieMatchUps,
      winningSide: matchUp.winningSide,
      score: scoreObject,
    }) &&
      IN_PROGRESS) ||
    TO_BE_PLAYED;

  const removeWinningSide = !!(matchUp.winningSide && !hasWinner);
  const hasResults = (matchUp.tieMatchUps ?? []).find(
    ({ score, winningSide, matchUpStatus }) =>
      (score?.sets?.length && (score.sets[0].side1Score || score.sets[0].side2Score)) ||
      (matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)) ||
      winningSide,
  );

  // A DUAL WITH NO RUBBER RESULT HOLDS NO SCORE. The generator derives 0-0 whenever no
  // point is won, so clearing a dual's only result (or "clearing" a rubber that never had one) used to
  // store a 0-0 score on a TO_BE_PLAYED dual. The dual then differed from one that was never touched, and
  // read as UNDECIDED_WITH_SCORE. With no winner and no rubber holding anything, the score is removed.
  const noResult = !hasWinner && !hasResults;
  if (noResult) delete matchUp.score;

  let tieFormatRemoved;

  if (matchUp.tieFormat && !hasWinner && !hasResults) {
    // if matchUp.tieFormat is equivalent to hierarchical tieFormat, remove
    const inheritedTieFormat = resolveTieFormat({
      drawDefinition,
      structure,
      event,
    })?.tieFormat;

    if (inheritedTieFormat && JSON.stringify(tieFormat) === JSON.stringify(inheritedTieFormat)) {
      matchUp.tieFormatId = undefined;
      matchUp.tieFormat = undefined;
      tieFormatRemoved = true;
    }
  }

  // THE DUAL'S WRITE CAN FAIL, AND THE CALLER HEARS OF IT. This call's result was discarded, so a
  // failed write of the dual's status left every line scored and the dual unchanged while the
  // caller reported success. Fault injection (`cascadeWriteErrorsReachTheCaller.test.ts`) is the
  // only known way to make it fail; the context names the site so the injection can find it.
  const written = modifyMatchUpScore({
    appliedPolicies: params.appliedPolicies,
    matchUpStatus: newMatchUpStatus,
    context: 'updateTieMatchUpScore',
    score: noResult ? undefined : scoreObject,
    removeWinningSide,
    tournamentRecord,
    drawDefinition,
    removeScore,
    winningSide,
    matchUpId,
    matchUp,
    event,
  });
  if (written.error) return written;

  return {
    ...SUCCESS,
    score: scoreObject,
    removeWinningSide,
    tieFormatRemoved,
    winningSide,
  };
}

/** a dual kept as it stands: its lines changed, so its round robin or ad hoc tally is written again (`retallyDual`) */
function keptDual(args: Parameters<typeof retallyDual>[0]): { error?: ErrorType; success?: boolean; score?: Score } {
  const { matchUp } = args;
  const tallied = retallyDual(args);
  if (tallied.error) return { error: tallied.error };
  return { ...SUCCESS, score: matchUp.score };
}

/** the dual holds a pending exit the cascade put there, its lines decide nothing: kept as it stands, its tieFormat too */
function keepsPendingCascadeExit(
  matchUp: MatchUp,
  winningSide?: number,
  heldTieFormat?: MatchUp['tieFormat'],
): boolean {
  const projectsWinner = !!winningSide && [1, 2].includes(winningSide);
  if (projectsWinner || matchUp.winningSide || !isExit(matchUp.matchUpStatus) || !isPropagatedExit({ matchUp }))
    return false;
  restoreTieFormat(matchUp, heldTieFormat);
  return true;
}

function restoreTieFormat(matchUp: MatchUp, heldTieFormat?: MatchUp['tieFormat']) {
  if (heldTieFormat) matchUp.tieFormat = heldTieFormat;
  else delete matchUp.tieFormat;
}

// the tournament named, or else the one that holds the event or draw; an id held by more than one is refused
function resolveTournamentId(params: UpdateTieMatchUpScoreArgs & { tournamentRecords: TournamentRecords }): {
  tournamentId?: string;
  error?: ErrorType;
} {
  const tournamentId = params.tournamentId || params.tournamentRecord?.tournamentId;
  if (tournamentId) return { tournamentId };
  return findTournamentId({
    tournamentRecords: params.tournamentRecords,
    drawId: params.drawDefinition?.drawId,
    eventId: params.event?.eventId,
  });
}

/**
 * A matchUp that is not a dual is refused. Whether the dual's score is its own (disableAutoCalc) or reported (a tieFormat declaring scoreSource: REPORTED states
 * that the aggregate is authoritative and the lines are unpopulated by design, so there is nothing to derive a score
 * FROM; disableAutoCalc is the per-matchUp manual override of the same effect). Every other path writes and ends in
 * the dual's tally, and a tally that would refuse is refused here, before any write.
 */
function preflightDual(args: {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  removeScore?: boolean;
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
}) {
  const { drawDefinition, structure, matchUp, event, removeScore } = args;
  if (!matchUp.tieMatchUps) return { refusal: { error: INVALID_MATCHUP } };
  const disableAutoCalc = firstClassOrExtension({
    element: matchUp,
    attribute: 'disableAutoCalc',
    name: DISABLE_AUTO_CALC,
  });
  const scoreIsReported =
    resolveTieScoreSource({ drawDefinition, structure, matchUp, event }) === TieScoreSourceEnum.REPORTED;
  const keepsStoredScore = (disableAutoCalc || scoreIsReported) && !removeScore;
  const refusal: { error?: ErrorType } | undefined = keepsStoredScore ? undefined : dualTallyRefusal(args);
  return { disableAutoCalc, scoreIsReported, refusal };
}
