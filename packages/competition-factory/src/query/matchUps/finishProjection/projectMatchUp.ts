import { matchOver, matchPlay, UnmodelledSegment, type ModelContext } from './pointModel';
import { resolveFormat, type MatchRule } from '@Helpers/matchUpFormatCode/matchRule';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { average, given, summarize, type Outcomes } from './moments';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { readScorePosition } from './scorePosition';

// types
import type { ByWinner, FinishProjectionMatchUp, MatchUpFinishProjection, ProjectOptions } from './types';

/** the spread that holds about 80% of a normal distribution: 1.2816 standard deviations each side */
const Z80 = 1.2816;
/** points of play before a match's own pace counts as much as its format's average */
const PACE_WEIGHT = 40;

const round = (value: number) => Math.round(value * 100) / 100;

/** a matchUp with a winner, or a status that ends it */
export const isComplete = (matchUp: FinishProjectionMatchUp) =>
  !!matchUp.winningSide || (!!matchUp.matchUpStatus && completedMatchUpStatuses.includes(matchUp.matchUpStatus));

/** minutes played: the schedule's measured time, else the time since the start */
export function elapsedMinutes(matchUp: FinishProjectionMatchUp, now?: number): number {
  const milliseconds = matchUp.schedule?.milliseconds;
  if (typeof milliseconds === 'number' && milliseconds > 0) return milliseconds / 60000;
  const start = matchUp.schedule?.startTime ? Date.parse(matchUp.schedule.startTime) : NaN;
  if (now === undefined || Number.isNaN(start) || now <= start) return 0;
  return (now - start) / 60000;
}

const endAt = (now: number | undefined, minutes: number) =>
  now === undefined ? undefined : new Date(now + minutes * 60000).toISOString();

function rangeOf(mean: number, sd: number, floor: number): [number, number] {
  return [round(Math.max(floor, mean - Z80 * sd)), round(mean + Z80 * sd)];
}

/** a format the point model does not cover: the elapsed time against the format's average */
function averageProjection(matchUp: FinishProjectionMatchUp, options: ProjectOptions): MatchUpFinishProjection {
  const averageMinutes = options.averageMinutes(matchUp);
  const elapsed = elapsedMinutes(matchUp, options.now);
  const left = Math.max(0, averageMinutes - elapsed);
  return {
    matchUpId: matchUp.matchUpId,
    basis: 'average',
    expectedMinutesLeft: round(left),
    range: [round(left * 0.5), round(Math.max(left * 1.5, left + 5))],
    fractionComplete: round(elapsed + left ? elapsed / (elapsed + left) : 0),
    ...(options.now !== undefined ? { expectedEnd: endAt(options.now, left) } : {}),
  };
}

/** timed segments: the clock decides; the segments still to play plus what is left of the one in play */
function clockProjection(
  matchUp: FinishProjectionMatchUp,
  match: MatchRule,
  options: ProjectOptions,
): MatchUpFinishProjection {
  const parsed = parse(match.code);
  const minutes = parsed?.setFormat?.minutes ?? options.averageMinutes(matchUp) / Math.max(1, match.n);
  const finalMinutes = parsed?.finalSetFormat?.minutes ?? minutes;
  const total = minutes * Math.max(0, match.n - 1) + finalMinutes;
  const elapsed = elapsedMinutes(matchUp, options.now);
  const closed = (matchUp.score?.sets ?? []).filter((set) => set.winningSide).length;
  const left = elapsed > 0 ? Math.max(0, total - elapsed) : Math.max(0, total - closed * minutes);
  return {
    matchUpId: matchUp.matchUpId,
    basis: 'clock',
    expectedMinutesLeft: round(left),
    range: [round(left), round(left + Math.min(10, minutes / 4))],
    fractionComplete: round(total ? 1 - left / total : 0),
    ...(options.now !== undefined ? { expectedEnd: endAt(options.now, left) } : {}),
  };
}

const hasTimedSegment = (match: MatchRule) =>
  [match.ordinary, match.final, ...Object.values(match.numbered ?? {})].some((rule) => rule?.kind === 'timed');

type Modelled = {
  projection: MatchUpFinishProjection;
  byWinner: ByWinner;
};

function endsThisSet(match: MatchRule, setsWon: [number, number], setOutcomes: Outcomes): number {
  let chance = 0;
  for (const label of Object.keys(setOutcomes).sort()) {
    const next: [number, number] = [setsWon[0] + (label[0] === 'A' ? 1 : 0), setsWon[1] + (label[0] === 'B' ? 1 : 0)];
    if (matchOver(match, next)) chance += setOutcomes[label].p;
  }
  return chance;
}

/** the point model applied to a matchUp's score */
function modelled(matchUp: FinishProjectionMatchUp, match: MatchRule, options: ProjectOptions): Modelled {
  const context: ModelContext = { s: options.s };
  const play = matchPlay(match, context);
  const reading = readScorePosition(match, matchUp.score, context);
  const servers = [true, false];
  const over = matchOver(match, reading.setsWon);
  const root = over
    ? { [over]: { p: 1, e1: 0, e2: 0, min: 0 } }
    : average(servers.map((serverA) => play.fromPosition(reading.setsWon, serverA, reading.position)));
  const fresh = summarize(average(servers.map((serverA) => play.from([0, 0], serverA))));
  const left = summarize(root);

  const averageMinutes = options.averageMinutes(matchUp);
  let rate = fresh.mean ? averageMinutes / fresh.mean : 0;
  const elapsed = elapsedMinutes(matchUp, options.now);
  if (elapsed > 0 && reading.played > 0) {
    const weight = reading.played / (reading.played + PACE_WEIGHT);
    rate = weight * (elapsed / reading.played) + (1 - weight) * rate;
  }

  const minutes = left.mean * rate;
  const setOutcomes = over
    ? {}
    : average(servers.map((serverA) => play.currentSet(reading.setsWon, serverA, reading.position)));
  const projection: MatchUpFinishProjection = {
    matchUpId: matchUp.matchUpId,
    basis: reading.hasPoints ? 'points' : 'games',
    minPointsLeft: left.min,
    expectedPointsLeft: round(left.mean),
    pointsLeftSpread: round(left.sd),
    expectedMinutesLeft: round(minutes),
    range: rangeOf(minutes, left.sd * rate, left.min * rate),
    endsThisSet: round(over ? 1 : endsThisSet(match, reading.setsWon, setOutcomes)),
    fractionComplete: round(reading.played + left.mean ? reading.played / (reading.played + left.mean) : 0),
    winProbability: [round(root['1']?.p ?? 0), round(root['2']?.p ?? 0)],
    ...(options.now !== undefined ? { expectedEnd: endAt(options.now, minutes) } : {}),
  };
  const byWinner = ['1', '2'].map((label) => {
    const outcome = given(root, label);
    return { p: outcome.p, mean: outcome.mean * rate, sd: outcome.sd * rate };
  });
  return { projection, byWinner };
}

/** one matchUp's projection, with its remaining minutes by winner for a tie that holds it */
export function projectSingle(matchUp: FinishProjectionMatchUp, options: ProjectOptions): Modelled {
  const match = resolveFormat(matchUp.matchUpFormat);
  const even = (projection: MatchUpFinishProjection): Modelled => {
    const sd = (projection.range[1] - projection.range[0]) / (2 * Z80);
    const half = { p: 0.5, mean: projection.expectedMinutesLeft, sd };
    return { projection, byWinner: [half, { ...half }] };
  };
  if (!match) return even(averageProjection(matchUp, options));
  if (hasTimedSegment(match)) return even(clockProjection(matchUp, match, options));
  try {
    return modelled(matchUp, match, options);
  } catch (error) {
    if (error instanceof UnmodelledSegment) return even(averageProjection(matchUp, options));
    throw error;
  }
}
