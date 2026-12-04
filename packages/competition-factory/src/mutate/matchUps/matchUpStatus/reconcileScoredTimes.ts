import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { canonicalJson } from '@Tools/canonicalJson';
import { nowIso } from '@Tools/clock';

// constants and types
import { completedMatchUpStatuses, DEAD_RUBBER } from '@Constants/matchUpStatusConstants';
import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';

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

function storedResult({ matchUpStatus, winningSide, score }: MatchUp): string {
  return canonicalJson([matchUpStatus, winningSide, score]);
}

/** Write the result's first time and clear the time of a result that has been withdrawn. */
export function applyScoredTime(matchUp: MatchUp, action = scoredTimeAction(matchUp)): void {
  if (action === 'initialize') {
    matchUp.schedule ??= {};
    matchUp.schedule.scoredTime = nowIso({ kind: 'scoredTime', target: matchUp });
  } else if (action === 'clear' && matchUp.schedule) delete matchUp.schedule.scoredTime;
}

/**
 * Stamp results produced by the cascade and clear obsolete scored times.
 *
 * An untouched historical result may have no timestamp. Only a result the cascade changed gains one.
 * An unscored matchUp always loses a stale time, including one left by a previous write. Its notice
 * follows settlement so rest and scheduling readers see the final draw.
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
    if (action === 'retain') continue;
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
