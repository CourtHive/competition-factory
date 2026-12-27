import { ruleForSet } from '@Helpers/matchUpFormatCode/matchRule';
import { chain, point, settled, type Outcomes } from './moments';

// types
import type { GameRule, MatchRule, RaceRule, SegmentRule, StandardRule } from '@Helpers/matchUpFormatCode/matchRule';

/**
 * The point model: every countable format reduced to points.
 *
 * - A game point goes to the server with probability `s` (the serve assumption); both sides are treated as equal, so
 *   the model projects how long play has left, not who is better.
 * - A tiebreak or a tiebreak-only set is a race of points at even odds: service alternates through it.
 * - Who serves is carried from game to game and set to set, so a caller that cannot read it from a score averages
 *   over both possibilities once, at the start.
 *
 * A race with no end (advantage games and sets) is cut off after `TIE_LIMIT` ties, where the next point or game
 * decides: the chance of reaching it is below 10⁻¹⁵ for any realistic `s`, so the figures are exact in practice and
 * the recursion is finite.
 */
const TIE_LIMIT = 50;
/** the longest consecutive-points game the model follows before the next point decides */
const POINT_LIMIT = 400;

/** a segment kind the point model does not cover (timed, combined, outs, shootout) */
export class UnmodelledSegment extends Error {}

type Race = (a: number, b: number) => Outcomes;

/** a race to `to` won by `margin`, side A winning each point with probability `p`; `deuceCap` ties make it decisive */
export function race(rule: RaceRule, p: number, deuceCap?: number): Race {
  const memo = new Map<string, Outcomes>();
  const from = (a: number, b: number, ties: number): Outcomes => {
    if (a >= rule.to && a - b >= rule.margin) return settled('A');
    if (b >= rule.to && b - a >= rule.margin) return settled('B');
    let count = ties;
    let [x, y] = [a, b];
    if (x >= rule.to - 1 && y >= rule.to - 1) {
      const base = rule.to - 1;
      [x, y] = [base + Math.max(0, a - b), base + Math.max(0, b - a)];
      if (x === y) count += 1;
      if (x === y && ((deuceCap !== undefined && count >= deuceCap) || count >= TIE_LIMIT))
        return chain(point(p), (outcome) => settled(outcome));
    }
    const key = `${x}|${y}|${count}`;
    const known = memo.get(key);
    if (known) return known;
    const result = chain(point(p), (outcome) => from(outcome === 'A' ? x + 1 : x, outcome === 'B' ? y + 1 : y, count));
    memo.set(key, result);
    return result;
  };
  return (a, b) => from(a, b, 0);
}

/** a game won by `run` consecutive points */
function consecutive(run: number, p: number): Outcomes {
  const memo = new Map<string, Outcomes>();
  const from = (last: string, streak: number, played: number): Outcomes => {
    if (streak >= run) return settled(last);
    if (played >= POINT_LIMIT) return chain(point(p), (outcome) => settled(outcome));
    const key = `${last}|${streak}|${played}`;
    const known = memo.get(key);
    if (known) return known;
    const result = chain(point(p), (outcome) => from(outcome, outcome === last ? streak + 1 : 1, played + 1));
    memo.set(key, result);
    return result;
  };
  return from('', 0, 0);
}

export type ModelContext = { s: number };

/** a game, side A serving when `serverA`, from the points already played in it */
export function game(rule: GameRule, serverA: boolean, context: ModelContext, points: [number, number] = [0, 0]) {
  const p = serverA ? context.s : 1 - context.s;
  if (rule.kind === 'consecutive') return consecutive(rule.run, p);
  return race({ to: 4, margin: 2 }, p, rule.deuceCap)(points[0], points[1]);
}

const TIEBREAK_ODDS = 0.5;

/** the outcome label of a set: its winner, and whether side A serves the next game ('a') or side B ('b') */
const setLabel = (winner: string, nextServerA: boolean) => `${winner}${nextServerA ? 'a' : 'b'}`;

export type SetPosition = {
  games: [number, number];
  /** a tiebreak game in progress */
  tiebreak?: [number, number];
  /** the current game's points, when a live score records them */
  points?: [number, number];
};

/** a standard set from a position, side A serving the next game when `serverA` */
function standardSet(rule: StandardRule, context: ModelContext) {
  const memo = new Map<string, Outcomes>();
  const games = new Map<boolean, Outcomes>();
  const gameFor = (serverA: boolean, points?: [number, number]) => {
    if (points) return game(rule.game, serverA, context, points);
    let outcomes = games.get(serverA);
    if (!outcomes) {
      outcomes = game(rule.game, serverA, context);
      games.set(serverA, outcomes);
    }
    return outcomes;
  };
  const tiebreakRace = rule.tiebreak ? race(rule.tiebreak.race, TIEBREAK_ODDS) : undefined;
  const from = (ga: number, gb: number, serverA: boolean, ties: number, position?: SetPosition): Outcomes => {
    if (ga >= rule.setTo && ga - gb >= rule.winBy) return settled(setLabel('A', serverA));
    if (gb >= rule.setTo && gb - ga >= rule.winBy) return settled(setLabel('B', serverA));
    if (rule.tiebreak && tiebreakRace && ga === rule.tiebreak.at && gb === rule.tiebreak.at) {
      const [a, b] = position?.tiebreak ?? [0, 0];
      // the side that served first in the tiebreak receives first in the next set
      return chain(tiebreakRace(a, b), (winner) => settled(setLabel(winner, !serverA)));
    }
    let count = ties;
    let [x, y] = [ga, gb];
    // an advantage set past setTo - 1 all depends only on the lead: fold it, and count the ties
    if (!rule.tiebreak && ga >= rule.setTo - 1 && gb >= rule.setTo - 1) {
      const base = rule.setTo - 1;
      [x, y] = [base + Math.max(0, ga - gb), base + Math.max(0, gb - ga)];
      if (x === y) count += 1;
    }
    const points = position?.points;
    const key = `${x}|${y}|${serverA}|${count}`;
    const known = points ? undefined : memo.get(key);
    if (known) return known;
    const unit = gameFor(serverA, count >= TIE_LIMIT ? undefined : points);
    const next = (winner: string) =>
      count >= TIE_LIMIT
        ? settled(setLabel(winner, !serverA))
        : from(winner === 'A' ? x + 1 : x, winner === 'B' ? y + 1 : y, !serverA, count);
    const result = chain(unit, next);
    if (!points) memo.set(key, result);
    return result;
  };
  return (serverA: boolean, position?: SetPosition) =>
    from(position?.games[0] ?? 0, position?.games[1] ?? 0, serverA, 0, position);
}

/** one set of any modelled kind, from a position */
export function setPlay(rule: SegmentRule, context: ModelContext) {
  if (rule.kind === 'standard') return standardSet(rule, context);
  if (rule.kind === 'tiebreakOnly') {
    const tiebreakRace = race(rule.race, TIEBREAK_ODDS);
    return (serverA: boolean, position?: SetPosition) => {
      const [a, b] = position?.tiebreak ?? [0, 0];
      return chain(tiebreakRace(a, b), (winner) => settled(setLabel(winner, !serverA)));
    };
  }
  throw new UnmodelledSegment(rule.kind);
}

/** the result label when the match is over at these sets won, else undefined: '1', '2', or '0' for no winner */
export function matchOver(match: MatchRule, setsWon: [number, number]): string | undefined {
  const [a, b] = setsWon;
  const played = a + b;
  if (match.aggregate) return played >= match.n ? '0' : undefined;
  if (match.mode === 'exactly') {
    if (played < match.n) return undefined;
    if (a === b) return '0';
    return a > b ? '1' : '2';
  }
  if (a >= match.setsToWin) return '1';
  if (b >= match.setsToWin) return '2';
  return played >= match.n ? '0' : undefined;
}

/** the rest of a match from the sets won, side A serving the next game when `serverA` */
export function matchPlay(match: MatchRule, context: ModelContext) {
  const memo = new Map<string, Outcomes>();
  const sets = new Map<SegmentRule, ReturnType<typeof setPlay>>();
  const playFor = (rule: SegmentRule) => {
    let play = sets.get(rule);
    if (!play) {
      play = setPlay(rule, context);
      sets.set(rule, play);
    }
    return play;
  };
  const afterSet = (setsWon: [number, number], label: string) =>
    from(
      [label[0] === 'A' ? setsWon[0] + 1 : setsWon[0], label[0] === 'B' ? setsWon[1] + 1 : setsWon[1]],
      label[1] === 'a',
    );
  const from = (setsWon: [number, number], serverA: boolean): Outcomes => {
    const over = matchOver(match, setsWon);
    if (over) return settled(over);
    const key = `${setsWon[0]}|${setsWon[1]}|${serverA}`;
    const known = memo.get(key);
    if (known) return known;
    const rule = ruleForSet(match, setsWon[0] + setsWon[1] + 1, setsWon);
    const result = chain(playFor(rule)(serverA), (label) => afterSet(setsWon, label));
    memo.set(key, result);
    return result;
  };
  /** the set in play from a position, then the rest of the match */
  const fromPosition = (setsWon: [number, number], serverA: boolean, position?: SetPosition): Outcomes => {
    if (!position) return from(setsWon, serverA);
    const rule = ruleForSet(match, setsWon[0] + setsWon[1] + 1, setsWon);
    return chain(playFor(rule)(serverA, position), (label) => afterSet(setsWon, label));
  };
  /** the set in play alone, labelled by its winner */
  const currentSet = (setsWon: [number, number], serverA: boolean, position?: SetPosition): Outcomes => {
    const rule = ruleForSet(match, setsWon[0] + setsWon[1] + 1, setsWon);
    return playFor(rule)(serverA, position);
  };
  return { from, fromPosition, currentSet };
}
