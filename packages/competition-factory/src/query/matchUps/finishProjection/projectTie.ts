import { elapsedMinutes, isComplete, projectSingle } from './projectMatchUp';
import { resolveFormat } from '@Helpers/matchUpFormatCode/matchRule';

// types
import type {
  ByWinner,
  FinishProjectionMatchUp,
  MatchUpFinishProjection,
  ProjectOptions,
  TieProjection,
} from './types';
import type { CollectionDefinition, TieFormat } from '@Types/tournamentTypes';

/**
 * A tie (a dual or team matchUp) on a clock. Its lines can run at the same time, and often do: every singles line of
 * a college dual can start together. So the tie is not projected by putting lines in order. At each minute t, every
 * line still to finish is either finished and won by side 1, finished and won by side 2, or still playing, from its
 * own projection by winner. Lines are independent, so the distribution of each side's banked value at t is a small
 * convolution, exact for the grid. The tie is decided at t when a side reaches the value goal (or, with aggregate
 * value, when every line is done). The expected end is the area above the decided-by curve.
 */
const Z_TAIL = 4;
const MAX_MINUTES = 720;
const CURVE_STEP = 5;

type Pair = [number, number];

/** a line still to finish: its value to each side when it finishes, and its finish time by winner */
type Line = {
  matchUpId: string;
  byWinner: ByWinner;
  /** minutes from now before it starts */
  offset: number;
  /** the value each side gains when this line finishes, by winner */
  gain: [Pair, Pair];
};

/** a scoring unit of the tie: a line on its own, or a collection whose value goes to the side winning most of it */
type Unit = { lines: Line[]; collection?: { value: number; count: number; won: Pair } };

type LineState = 'won1' | 'won2' | 'open';
type Override = { matchUpId: string; state: 'finished' | 'open' };

/** the normal distribution function */
function phi(x: number): number {
  // Abramowitz and Stegun 7.1.26: an error below 1.5e-7, deterministic
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

function finishedBy(byWinner: ByWinner[number], minutes: number): number {
  if (!(byWinner.p > 0)) return 0;
  if (!(byWinner.sd > 0)) return minutes >= byWinner.mean ? 1 : 0;
  return phi((minutes - byWinner.mean) / byWinner.sd);
}

/** a line's state at `minutes` from now, as chances */
function lineStates(line: Line, minutes: number, override?: Override): Record<LineState, number> {
  if (override?.matchUpId === line.matchUpId && override.state === 'open') return { won1: 0, won2: 0, open: 1 };
  const [one, two] = line.byWinner;
  if (override?.matchUpId === line.matchUpId) {
    const total = one.p + two.p || 1;
    return { won1: one.p / total, won2: two.p / total, open: 0 };
  }
  const t = minutes - line.offset;
  const won1 = one.p * finishedBy(one, t);
  const won2 = two.p * finishedBy(two, t);
  return { won1, won2, open: Math.max(0, 1 - won1 - won2) };
}

type Distribution = Map<string, number>;
const keyOf = (pair: Pair) => `${pair[0]}|${pair[1]}`;
const pairOf = (key: string): Pair => key.split('|').map(Number) as Pair;

function convolve(distribution: Distribution, gains: [Pair, number][]): Distribution {
  const next: Distribution = new Map();
  for (const [key, p] of distribution) {
    const [a, b] = pairOf(key);
    for (const [[da, db], q] of gains) {
      if (!(q > 0)) continue;
      const target = keyOf([a + da, b + db]);
      next.set(target, (next.get(target) ?? 0) + p * q);
    }
  }
  return next;
}

/** a collection unit's award at `minutes`: enumerate its open lines' states */
function collectionGains(unit: Unit, minutes: number, override?: Override): [Pair, number][] {
  const collection = unit.collection!;
  let outcomes: [Pair, number][] = [[collection.won, 1]];
  for (const line of unit.lines) {
    const states = lineStates(line, minutes, override);
    const next: [Pair, number][] = [];
    for (const [[w1, w2], p] of outcomes) {
      next.push([[w1 + 1, w2], p * states.won1], [[w1, w2 + 1], p * states.won2], [[w1, w2], p * states.open]);
    }
    outcomes = next;
  }
  const majority = collection.count / 2;
  const award: Record<string, number> = {};
  const gainFor = (w1: number, w2: number): Pair => {
    if (w1 > majority) return [collection.value, 0];
    if (w2 > majority) return [0, collection.value];
    return [0, 0];
  };
  for (const [[w1, w2], p] of outcomes) {
    const gain = gainFor(w1, w2);
    award[keyOf(gain)] = (award[keyOf(gain)] ?? 0) + p;
  }
  return Object.keys(award)
    .sort()
    .map((key) => [pairOf(key), award[key]]);
}

function unitGains(unit: Unit, minutes: number, override?: Override): [Pair, number][] {
  if (unit.collection) return collectionGains(unit, minutes, override);
  const [line] = unit.lines;
  const states = lineStates(line, minutes, override);
  return [
    [line.gain[0], states.won1],
    [line.gain[1], states.won2],
    [[0, 0], states.open],
  ];
}

type TieState = { banked: Pair; units: Unit[]; goal?: number; aggregate: boolean };

/** whether a side has reached the goal: [decided, side 1 reached, side 2 reached] */
function reached(tie: TieState, [a, b]: Pair): [boolean, boolean, boolean] {
  if (tie.goal === undefined) return [false, false, false];
  return [a >= tie.goal || b >= tie.goal, a >= tie.goal, b >= tie.goal];
}

type Moment = { decided: number; won1: number; won2: number };

/** the chance the tie is decided by `minutes`, and each side's share of it */
function decidedAt(tie: TieState, minutes: number, override?: Override): Moment {
  let distribution: Distribution = new Map([[keyOf(tie.banked), 1]]);
  for (const unit of tie.units) distribution = convolve(distribution, unitGains(unit, minutes, override));
  if (tie.aggregate) return aggregateMoment(tie, minutes, distribution, override);
  const moment: Moment = { decided: 0, won1: 0, won2: 0 };
  for (const [key, p] of distribution) {
    const [decided, one, two] = reached(tie, pairOf(key));
    if (!decided) continue;
    moment.decided += p;
    const share = one && two ? 0.5 : 1;
    if (one) moment.won1 += p * share;
    if (two) moment.won2 += p * share;
  }
  return moment;
}

/** aggregate value: decided once every line is done, won on the greater total */
function aggregateMoment(tie: TieState, minutes: number, distribution: Distribution, override?: Override): Moment {
  let allDone = 1;
  for (const unit of tie.units) for (const line of unit.lines) allDone *= 1 - lineStates(line, minutes, override).open;
  let won1 = 0;
  let won2 = 0;
  for (const [key, p] of distribution) {
    const [a, b] = pairOf(key);
    if (a > b) won1 += p;
    else if (b > a) won2 += p;
    else {
      won1 += p / 2;
      won2 += p / 2;
    }
  }
  return { decided: allDone, won1: won1 * allDone, won2: won2 * allDone };
}

function collectionOf(tieFormat: TieFormat, collectionId?: string): CollectionDefinition | undefined {
  return tieFormat.collectionDefinitions?.find((definition) => definition.collectionId === collectionId);
}

function lineValue(definition: CollectionDefinition | undefined, position?: number): number {
  const profile = definition?.collectionValueProfiles?.find((entry) => entry.collectionPosition === position);
  return profile?.matchUpValue ?? definition?.matchUpValue ?? 0;
}

/** sets each side has won in a line, from its stored sets */
function setsWonOf(matchUp: FinishProjectionMatchUp): Pair {
  const won: Pair = [0, 0];
  for (const set of matchUp.score?.sets ?? []) if (set.winningSide) won[set.winningSide - 1] += 1;
  return won;
}

function gamesWonOf(matchUp: FinishProjectionMatchUp): Pair {
  const won: Pair = [0, 0];
  for (const set of matchUp.score?.sets ?? []) {
    won[0] += set.side1Score ?? 0;
    won[1] += set.side2Score ?? 0;
  }
  return won;
}

/** what a line holds now and what it adds when it finishes, for a matchUp, set or score value */
function lineValues(definition: CollectionDefinition | undefined, line: FinishProjectionMatchUp, setsToWin: number) {
  const banked: Pair = [0, 0];
  const value = lineValue(definition, line.collectionPosition);
  const setValue = definition?.setValue ?? 0;
  const scoreValue = definition?.scoreValue ?? 0;
  const sets = setsWonOf(line);
  const games = gamesWonOf(line);
  banked[0] += sets[0] * setValue + games[0] * scoreValue;
  banked[1] += sets[1] * setValue + games[1] * scoreValue;
  if (isComplete(line)) {
    if (line.winningSide === 1) banked[0] += value;
    if (line.winningSide === 2) banked[1] += value;
  }
  // at a finish the winner completes its sets; games added later are not projected
  const gain: [Pair, Pair] = [
    [value + Math.max(0, setsToWin - sets[0]) * setValue, 0],
    [0, value + Math.max(0, setsToWin - sets[1]) * setValue],
  ];
  return { banked, gain };
}

const setsToWinOf = (matchUpFormat?: string) => resolveFormat(matchUpFormat)?.setsToWin ?? 1;

function startOffset(line: FinishProjectionMatchUp, now?: number): number {
  if (now === undefined || line.score?.sets?.length) return 0;
  const start = line.schedule?.isoDateString ? Date.parse(line.schedule.isoDateString) : NaN;
  return Number.isNaN(start) || start <= now ? 0 : (start - now) / 60000;
}

type Assembled = { tie: TieState; lines: Record<string, MatchUpFinishProjection>; decidedIds: string[] };

function assemble(matchUp: FinishProjectionMatchUp, tieFormat: TieFormat, options: ProjectOptions): Assembled {
  const banked: Pair = [0, 0];
  const lines: Record<string, MatchUpFinishProjection> = {};
  const groups = new Map<string, Unit>();
  const units: Unit[] = [];
  const tieLines = [...(matchUp.tieMatchUps ?? [])].sort((a, b) => a.matchUpId.localeCompare(b.matchUpId));
  for (const line of tieLines) {
    const definition = collectionOf(tieFormat, line.collectionId);
    const matchUpFormat = line.matchUpFormat ?? definition?.matchUpFormat;
    const single = isComplete(line) ? undefined : projectSingle({ ...line, matchUpFormat }, options);
    const values = lineValues(definition, line, single ? setsToWinOf(matchUpFormat) : 0);
    banked[0] += values.banked[0];
    banked[1] += values.banked[1];
    if (definition?.collectionValue) {
      const key = definition.collectionId;
      let unit = groups.get(key);
      if (!unit) {
        unit = {
          lines: [],
          collection: { value: definition.collectionValue, count: definition.matchUpCount ?? 1, won: [0, 0] },
        };
        groups.set(key, unit);
        units.push(unit);
      }
      if (line.winningSide) unit.collection!.won[line.winningSide - 1] += 1;
      if (single)
        unit.lines.push({
          matchUpId: line.matchUpId,
          byWinner: single.byWinner,
          offset: startOffset(line, options.now),
          gain: [
            [0, 0],
            [0, 0],
          ],
        });
    } else if (single) {
      units.push({
        lines: [
          {
            matchUpId: line.matchUpId,
            byWinner: single.byWinner,
            offset: startOffset(line, options.now),
            gain: values.gain,
          },
        ],
      });
    }
    if (single) lines[line.matchUpId] = single.projection;
  }
  // a collection already decided banks its value, and its lines still to play can no longer change the tie
  const decidedIds: string[] = [];
  const open = units.filter((unit) => {
    const collection = unit.collection;
    if (!collection) return true;
    const majority = collection.count / 2;
    if (collection.won[0] > majority) banked[0] += collection.value;
    else if (collection.won[1] > majority) banked[1] += collection.value;
    else return unit.lines.length > 0;
    decidedIds.push(...unit.lines.map((line) => line.matchUpId));
    return false;
  });
  const goal = tieFormat.winCriteria?.aggregateValue ? undefined : tieFormat.winCriteria?.valueGoal;
  return { tie: { banked, units: open, goal, aggregate: !!tieFormat.winCriteria?.aggregateValue }, lines, decidedIds };
}

function horizonOf(tie: TieState): number {
  let horizon = 1;
  for (const unit of tie.units)
    for (const line of unit.lines)
      for (const winner of line.byWinner) horizon = Math.max(horizon, line.offset + winner.mean + Z_TAIL * winner.sd);
  return Math.min(MAX_MINUTES, Math.ceil(horizon));
}

const round = (value: number) => Math.round(value * 100) / 100;

function percentile(curve: number[], level: number): number {
  const index = curve.findIndex((decided) => decided >= level);
  return index < 0 ? curve.length : index;
}

function decidingProbability(tie: TieState, horizon: number): Record<string, number> {
  const result: Record<string, number> = {};
  for (const unit of tie.units) {
    for (const line of unit.lines) {
      let chance = 0;
      let before = 0;
      for (let minutes = 1; minutes <= horizon; minutes++) {
        const states = lineStates(line, minutes);
        const finished = 1 - states.open;
        const density = Math.max(0, finished - before);
        before = finished;
        if (!(density > 0)) continue;
        const withLine = decidedAt(tie, minutes, { matchUpId: line.matchUpId, state: 'finished' }).decided;
        const without = decidedAt(tie, minutes, { matchUpId: line.matchUpId, state: 'open' }).decided;
        chance += density * Math.max(0, withLine - without);
      }
      result[line.matchUpId] = round(chance);
    }
  }
  return result;
}

const finished = (matchUp: FinishProjectionMatchUp, tie: TieState): MatchUpFinishProjection => ({
  matchUpId: matchUp.matchUpId,
  basis: 'tie',
  expectedMinutesLeft: 0,
  range: [0, 0],
  fractionComplete: 1,
  winProbability: reached(tie, tie.banked)[1] ? [1, 0] : [0, 1],
});

/** a tie's projection, or undefined when it has no tieFormat to read values from */
export function projectTie(
  matchUp: FinishProjectionMatchUp,
  options: ProjectOptions,
): MatchUpFinishProjection | undefined {
  const { tieFormat } = matchUp;
  if (!tieFormat?.collectionDefinitions?.length) return undefined;
  const { tie, lines, decidedIds } = assemble(matchUp, tieFormat, options);
  const openIds = Object.keys(lines).sort();
  const clinched = !tie.aggregate && reached(tie, tie.banked)[0];
  const tieDetails = (decidedBy: TieProjection['decidedBy'], deciding: Record<string, number>): TieProjection => ({
    ...(tie.goal !== undefined ? { valueGoal: tie.goal } : {}),
    ...(tie.aggregate ? { aggregateValue: true } : {}),
    banked: [round(tie.banked[0]), round(tie.banked[1])],
    decidedBy,
    decidingProbability: Object.keys(deciding)
      .sort()
      .map((matchUpId) => ({ matchUpId, probability: deciding[matchUpId] })),
    deadMatchUpIds: clinched ? openIds : [...decidedIds].sort(),
    lines: openIds.map((matchUpId) => lines[matchUpId]),
  });
  if (clinched || !tie.units.length)
    return { ...finished(matchUp, tie), tie: tieDetails([{ minutes: 0, probability: 1 }], {}) };

  const horizon = horizonOf(tie);
  const curve: number[] = [];
  let expected = 0;
  for (let minutes = 0; minutes <= horizon; minutes++) {
    const decided = decidedAt(tie, minutes).decided;
    curve.push(decided);
    if (minutes < horizon) expected += 1 - decided;
  }
  const final = decidedAt(tie, horizon);
  const total = final.won1 + final.won2 || 1;
  const elapsed = elapsedMinutes(matchUp, options.now);
  const lineFractions = (matchUp.tieMatchUps ?? []).map((line) => lines[line.matchUpId]?.fractionComplete ?? 1);
  const fraction =
    elapsed > 0
      ? elapsed / (elapsed + expected)
      : lineFractions.reduce((a, b) => a + b, 0) / (lineFractions.length || 1);
  const decidedBy = curve
    .map((probability, minutes) => ({ minutes, probability: round(probability) }))
    .filter(({ minutes }) => minutes % CURVE_STEP === 0 || minutes === horizon);
  return {
    matchUpId: matchUp.matchUpId,
    basis: 'tie',
    expectedMinutesLeft: round(expected),
    range: [percentile(curve, 0.1), percentile(curve, 0.9)],
    fractionComplete: round(fraction),
    winProbability: [round(final.won1 / total), round(final.won2 / total)],
    ...(options.now !== undefined ? { expectedEnd: new Date(options.now + expected * 60000).toISOString() } : {}),
    tie: tieDetails(decidedBy, decidingProbability(tie, horizon)),
  };
}
