import { deleteScheduleAttributes } from '@Mutate/matchUps/schedule/deleteScheduleAttributes';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { canonicalJson } from '@Tools/canonicalJson';
import { nowIso } from '@Tools/clock';

// constants and types
import type { DrawDefinition, Event, MatchUp, MatchUpStatusUnion, Tournament } from '@Types/tournamentTypes';
import { completedMatchUpStatuses, COMPLETED, DEAD_RUBBER } from '@Constants/matchUpStatusConstants';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';

/**
 * Whether a matchUp carries a result: a winningSide, a score with value, or a completed status. The one
 * definition `schedule.scoredTime` is stamped and cleared against — `applyScoredTime` for the matchUp a
 * call targets, `reconcileScoredTimes` for every other matchUp the call touched, and v2's write plan.
 *
 * A DOUBLE_ELIMINATION decider made a DEAD_RUBBER was not played, so it is never scored and keeps no stamp from a
 * result it held before. A rubber of a team tie (a `collectionId`) is not affected: its DEAD_RUBBER keeps its score
 * and stamp like an ABANDONED line (the decider is the only other place a DEAD_RUBBER is in scope).
 */
export function matchUpIsScored(matchUp?: MatchUp): boolean {
  if (matchUp?.matchUpStatus === DEAD_RUBBER && !matchUp.collectionId) return false;
  return (
    !!matchUp?.winningSide ||
    checkScoreHasValue({ score: matchUp?.score }) ||
    (!!matchUp?.matchUpStatus && completedMatchUpStatuses.includes(matchUp.matchUpStatus))
  );
}

/** The stored-state cleanup predicate shared by the writer and v2's final fold. */
export function hasStaleScoredTime(matchUp?: MatchUp): boolean {
  return !!matchUp?.schedule?.scoredTime && !matchUpIsScored(matchUp);
}

/** Decide presence without reading time; pending initialization is a planning fact, never a stored timestamp. */
export function scoredTimeAction(matchUp: MatchUp, pending = false): 'retain' | 'initialize' | 'clear' {
  const present = pending || !!matchUp.schedule?.scoredTime;
  if (matchUpIsScored(matchUp)) return present ? 'retain' : 'initialize';
  return present ? 'clear' : 'retain';
}

/** Keep a legacy record's missing time until that result is rewritten. */
export function unstampedResults(matchUps: MatchUp[]): Map<string, string> {
  const results = new Map<string, string>();
  for (const matchUp of matchUps) {
    if (!matchUp.schedule?.scoredTime && matchUpIsScored(matchUp))
      results.set(matchUp.matchUpId, storedResult(matchUp));
  }
  return results;
}

/** The stored result's identity (status, winner, score), compared before and after a write. */
export function storedResult({ matchUpStatus, winningSide, score }: MatchUp): string {
  return canonicalJson([matchUpStatus, winningSide, score]);
}

type LineTime = (line: MatchUp) => string | undefined;
const storedLineTime: LineTime = (line) => line.schedule?.scoredTime;
const isCompleted = (status?: MatchUpStatusUnion) => !!status && completedMatchUpStatuses.includes(status);
const isDecided = (dual: MatchUp) => !!dual.winningSide || isCompleted(dual.matchUpStatus);

/**
 * A result entered on a TEAM dual itself rather than tallied from its lines: a dual scored by hand (`disableAutoCalc`),
 * a completed status the tally never writes (an exit or a double exit), or COMPLETED with no winner while a line is
 * still unfinished (a round robin dual its lines draw has every line finished). False for any other matchUp.
 */
export function dualHoldsOwnResult(dual?: MatchUp): boolean {
  if (!dual?.tieMatchUps?.length) return false;
  if (firstClassOrExtension({ element: dual, attribute: 'disableAutoCalc', name: DISABLE_AUTO_CALC })) return true;
  const status = dual.matchUpStatus;
  if (!isCompleted(status)) return false;
  if (status !== COMPLETED) return true;
  return !dual.winningSide && !dual.tieMatchUps.every(({ matchUpStatus }) => isCompleted(matchUpStatus));
}

/** The scored times of a dual's scored lines, as epoch milliseconds keyed to the stored string. */
function lineScoredTimes(dual: MatchUp, lineTime: LineTime): [number, string][] {
  const times: [number, string][] = [];
  for (const line of dual.tieMatchUps ?? []) {
    const time = matchUpIsScored(line) ? lineTime(line) : undefined;
    const ms = time ? Date.parse(time) : Number.NaN;
    if (time && !Number.isNaN(ms)) times.push([ms, time]);
  }
  return times;
}

/**
 * The time a TEAM dual decided by its lines carries: the latest `scoredTime` among its scored lines, so the dual
 * reads as finished when its last line was. Undefined for any other matchUp, for a dual not yet decided (it keeps
 * the time of its first score), for a result entered on the dual itself (`dualHoldsOwnResult`: it keeps the time it
 * was entered), and for a dual whose scored lines carry no time. `lineTime` reads a line's time where it is not yet
 * stored (v2's pending writes).
 */
export function lastLineScoredTime(dual: MatchUp | undefined, lineTime = storedLineTime): string | undefined {
  if (!dual?.tieMatchUps?.length || !isDecided(dual) || dualHoldsOwnResult(dual)) return undefined;
  let latest: [number, string] | undefined;
  for (const time of lineScoredTimes(dual, lineTime)) if (!latest || time[0] > latest[0]) latest = time;
  return latest?.[1];
}

/**
 * The time a TEAM dual is first stamped with. Decided by its lines, its last line's (`lastLineScoredTime`). Not yet
 * decided, its first score's: the earliest `scoredTime` among its scored lines, so a dual stored without a time (as
 * every dual before 8.0 is) is dated from its first line, not from the next line written. Undefined for any other
 * matchUp, for a result entered on the dual itself, and for a dual whose scored lines carry no time: each is stamped
 * with the time of the call.
 */
export function dualFirstScoredTime(dual: MatchUp | undefined, lineTime = storedLineTime): string | undefined {
  if (!dual?.tieMatchUps?.length || dualHoldsOwnResult(dual)) return undefined;
  if (isDecided(dual)) return lastLineScoredTime(dual, lineTime);
  let earliest: [number, string] | undefined;
  for (const time of lineScoredTimes(dual, lineTime)) if (!earliest || time[0] < earliest[0]) earliest = time;
  return earliest?.[1];
}

/**
 * Whether a TEAM dual holds a result before a call that a result entered on the dual would correct: `dualHoldsOwnResult`,
 * or COMPLETED with a winner, whether its lines decided it or it was entered on the dual (with or without a scored
 * line). A correction of a result never replaces its time. A dual still in progress holds no result, so a result
 * entered on it replaces the time its lines gave it. Read before the call, for `entersOwnDualResult`: a dual made
 * COMPLETED with a winner is not read as entering a result of its own, so it keeps a time it already holds. False for
 * any other matchUp.
 */
export function dualHeldOwnResult(dual?: MatchUp): boolean {
  if (!dual?.tieMatchUps?.length) return false;
  if (dualHoldsOwnResult(dual)) return true;
  return dual.matchUpStatus === COMPLETED && !!dual.winningSide;
}

/**
 * A result entered on a dual itself is stamped with the time of the call, as any result entered directly is: it does
 * not keep the time its lines gave the dual before. `heldOwnBefore` is `dualHeldOwnResult` of the dual before the
 * call, so a correction of a result entered on the dual keeps its time.
 */
export function entersOwnDualResult(dual: MatchUp, heldOwnBefore: boolean): boolean {
  return !heldOwnBefore && dualHoldsOwnResult(dual);
}

/** A stamped dual decided by its lines whose time is not its last line's. An unstamped dual is the initialize rule's. */
export function hasStaleDualScoredTime(matchUp?: MatchUp): boolean {
  const scoredTime = matchUp?.schedule?.scoredTime;
  if (!scoredTime) return false;
  const lastLine = lastLineScoredTime(matchUp);
  return !!lastLine && lastLine !== scoredTime;
}

/**
 * Write the result's first time and clear the time of a result that has been withdrawn. A TEAM dual takes its time from
 * its lines instead (`dualFirstScoredTime`), and once decided by them follows its last line when that line changes.
 */
export function applyScoredTime(matchUp: MatchUp, action = scoredTimeAction(matchUp)): void {
  if (action === 'initialize') {
    matchUp.schedule ??= {};
    matchUp.schedule.scoredTime = dualFirstScoredTime(matchUp) ?? nowIso({ kind: 'scoredTime', target: matchUp });
  } else if (action === 'clear') {
    deleteScheduleAttributes(matchUp, 'scoredTime');
  } else if (matchUp.schedule && hasStaleDualScoredTime(matchUp)) {
    matchUp.schedule.scoredTime = lastLineScoredTime(matchUp);
  }
}

/**
 * Stamp results produced by the cascade and clear obsolete scored times.
 *
 * An untouched historical result may have no timestamp. Only a result the cascade changed gains one.
 * An unscored matchUp always loses a stale time, including one left by a previous write. A TEAM dual decided by its
 * lines is moved to its last line's time (`hasStaleDualScoredTime`). Its notice follows settlement so rest and
 * scheduling readers see the final draw.
 */
export function reconcileScoredTimes({
  tournamentRecord,
  drawDefinition,
  matchUps,
  unstampedBefore,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUps: MatchUp[];
  unstampedBefore?: Map<string, string>;
  event?: Event;
}): void {
  for (const matchUp of matchUps) {
    if (!matchUp) continue;
    const action = scoredTimeAction(matchUp);
    if (action === 'retain' && !hasStaleDualScoredTime(matchUp)) continue;
    if (action === 'initialize') {
      if (unstampedBefore && unstampedBefore.get(matchUp.matchUpId) !== storedResult(matchUp))
        applyScoredTime(matchUp, action);
      continue;
    }
    applyScoredTime(matchUp, action);
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      context: 'reconcileScoredTimes',
      eventId: event?.eventId,
      drawDefinition,
      matchUp,
      event,
    });
  }
}
