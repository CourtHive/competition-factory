import { getMatchUpFormatTiming } from '@Query/extensions/matchUpFormatTiming/getMatchUpFormatTiming';
import { isComplete, projectSingle } from './projectMatchUp';
import { projectTie } from './projectTie';

// constants and types
import type {
  FinishProjectionMatchUp,
  MatchUpFinishProjection,
  ProjectMatchUpsFinishArgs,
  ProjectMatchUpsFinishResult,
  ProjectOptions,
} from './types';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { EventTypeUnion } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';

/** the chance a player wins a point on their own serve: a hold of about 0.78 */
export const DEFAULT_SERVER_POINT_WIN = 0.62;
/** the factory's default average, used when neither the matchUp nor a timing policy gives one */
const DEFAULT_AVERAGE_MINUTES = 90;

function nowOf(now: string | number | undefined): number | undefined {
  if (now === undefined) return undefined;
  const value = typeof now === 'number' ? now : Date.parse(now);
  return Number.isNaN(value) ? undefined : value;
}

/** a matchUp's average minutes: the assumption, else its schedule's, else its timing policy's, else the default */
function averageMinutesResolver(args: ProjectMatchUpsFinishArgs) {
  const fixed = args.assumptions?.averageMinutes;
  const cache = new Map<string, number>();
  return (matchUp: FinishProjectionMatchUp): number => {
    if (typeof fixed === 'number' && fixed > 0) return fixed;
    const scheduled = matchUp.schedule?.averageMinutes;
    if (typeof scheduled === 'number' && scheduled > 0) return scheduled;
    const { tournamentRecord } = args;
    if (!tournamentRecord || !matchUp.matchUpFormat) return DEFAULT_AVERAGE_MINUTES;
    const key = `${matchUp.eventId}|${matchUp.matchUpType}|${matchUp.matchUpFormat}`;
    const known = cache.get(key);
    if (known) return known;
    const event = tournamentRecord.events?.find((candidate) => candidate.eventId === matchUp.eventId);
    const timing = getMatchUpFormatTiming({
      eventType: matchUp.matchUpType === TEAM ? undefined : (matchUp.matchUpType as EventTypeUnion),
      matchUpFormat: matchUp.matchUpFormat,
      tournamentRecord,
      event,
    });
    const averageMinutes = 'averageMinutes' in timing ? timing.averageMinutes : undefined;
    const minutes = averageMinutes && averageMinutes > 0 ? averageMinutes : DEFAULT_AVERAGE_MINUTES;
    cache.set(key, minutes);
    return minutes;
  };
}

function compare(
  a: FinishProjectionMatchUp,
  b: FinishProjectionMatchUp,
  projections: Record<string, MatchUpFinishProjection>,
): number {
  const x = projections[a.matchUpId];
  const y = projections[b.matchUpId];
  return (
    x.expectedMinutesLeft - y.expectedMinutesLeft ||
    (x.minPointsLeft ?? Infinity) - (y.minPointsLeft ?? Infinity) ||
    (a.schedule?.courtId ?? '').localeCompare(b.schedule?.courtId ?? '') ||
    (a.schedule?.courtOrder ?? Infinity) - (b.schedule?.courtOrder ?? Infinity) ||
    a.matchUpId.localeCompare(b.matchUpId)
  );
}

/**
 * How close each matchUp is to its end, from its score alone: the points and minutes expected to be left, a range, the
 * chance it ends in the set in play, the chance each side wins, how complete it is, and the order the matchUps are
 * expected to finish in. A point score, when recorded, refines the estimate; a team matchUp is projected through its
 * tieFormat's values. Pure: it reads only what it is given, and the same matchUps always give the same result.
 */
export function projectMatchUpsFinish(args: ProjectMatchUpsFinishArgs): ProjectMatchUpsFinishResult {
  const { matchUps, assumptions } = args ?? {};
  if (!Array.isArray(matchUps)) return { error: INVALID_VALUES };
  const s = assumptions?.serverPointWin ?? DEFAULT_SERVER_POINT_WIN;
  if (!(s > 0 && s < 1)) return { error: INVALID_VALUES };
  const options: ProjectOptions = { s, now: nowOf(args.now), averageMinutes: averageMinutesResolver(args) };

  const projections: Record<string, MatchUpFinishProjection> = {};
  const open = matchUps.filter((matchUp) => matchUp?.matchUpId && !isComplete(matchUp));
  for (const matchUp of open) {
    const tie = matchUp.matchUpType === TEAM || matchUp.tieMatchUps?.length ? projectTie(matchUp, options) : undefined;
    projections[matchUp.matchUpId] = tie ?? projectSingle(matchUp, options).projection;
  }
  const order = [...open].sort((a, b) => compare(a, b, projections)).map((matchUp) => matchUp.matchUpId);
  return { ...SUCCESS, projections: order.map((matchUpId) => projections[matchUpId]), order };
}
