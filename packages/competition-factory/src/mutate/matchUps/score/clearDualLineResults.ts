import { deleteScheduleAttributes } from '@Mutate/matchUps/schedule/deleteScheduleAttributes';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants and types
import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * Whether a TEAM line holds anything of a result: a winner, a score with value, a status other than `TO_BE_PLAYED`,
 * the reasons or the exit data written with a result, a place in its collection's finishing order, or the time it was
 * scored.
 */
export function lineHoldsResult(line: MatchUp): boolean {
  return (
    !!line.winningSide ||
    checkScoreHasValue({ score: line.score }) ||
    (!!line.matchUpStatus && line.matchUpStatus !== TO_BE_PLAYED) ||
    !!line.matchUpStatusCode ||
    !!line.sideStatusCodes ||
    !!line.sideExitProvenance ||
    line.orderOfFinish !== undefined ||
    !!line.schedule?.scoredTime
  );
}

/** the lines of a stored TEAM dual that hold anything of a result (`lineHoldsResult`) */
export function linesHoldingResults(dual?: MatchUp): MatchUp[] {
  return (dual?.tieMatchUps ?? []).filter(lineHoldsResult);
}

/** the stored TEAM duals of a draw that are a BYE and still hold a line's result */
export function byeDualsHoldingLineResults(matchUps: MatchUp[]): MatchUp[] {
  return matchUps.filter((matchUp) => matchUp?.matchUpStatus === BYE && linesHoldingResults(matchUp).length);
}

/**
 * A BYE DUAL'S LINES CARRY NO RESULT: they read as the BYE through their dual. Once a call has settled, each TEAM dual
 * that is a BYE has its lines' results taken (`clearDualLineResults`). Asked of the settled draw rather than where a
 * writer makes a dual a BYE: a BYE a call places at a loser seat and replaces before it returns (a loser seat held
 * while an exit waits for its opponent) never stood, and the lines beneath it keep what they hold.
 */
export function reconcileByeDualLines({
  tournamentRecord,
  drawDefinition,
  matchUps,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUps: MatchUp[];
  event?: Event;
}): void {
  for (const dual of byeDualsHoldingLineResults(matchUps))
    clearDualLineResults({ context: 'reconcileByeDualLines', tournamentRecord, drawDefinition, dual, event });
}

/**
 * THE LINES OF A DUAL LOSE THEIR RESULTS WITH IT. Two writes take a TEAM dual's result away from under its lines: the
 * dual becoming a BYE (`reconcileByeDualLines`), and a clear of the dual itself (`TO_BE_PLAYED`, no winner, no score,
 * `setMatchUpState`). Each line that holds a result is written as a line's own clear
 * writes it (`modifyMatchUpScore`): `TO_BE_PLAYED`, no winner, no score, no status reasons, no exit data, no place in
 * its collection's finishing order, and no `scoredTime`; and announced. The line's schedule, format and participants
 * are not a result and are kept.
 *
 * Returns the lines written; a dual whose lines hold no result is not touched.
 */
export function clearDualLineResults({
  tournamentRecord,
  drawDefinition,
  context,
  event,
  dual,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  context: string;
  event?: Event;
  dual: MatchUp;
}): MatchUp[] {
  const lines = linesHoldingResults(dual);
  for (const line of lines) {
    // a line with no result has no time it was scored (`matchUpIsScored`); taken before the write that announces it
    deleteScheduleAttributes(line, 'scoredTime');
    modifyMatchUpScore({
      matchUpId: line.matchUpId,
      clearsStatusReasons: true,
      matchUpStatus: TO_BE_PLAYED,
      removeWinningSide: true,
      removeScore: true,
      tournamentRecord,
      drawDefinition,
      matchUp: line,
      context,
      event,
    });
  }
  return lines;
}
