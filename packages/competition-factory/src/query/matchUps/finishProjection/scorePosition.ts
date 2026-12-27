import { ruleForSet, type MatchRule, type SegmentRule } from '@Helpers/matchUpFormatCode/matchRule';
import { game, race, UnmodelledSegment, type ModelContext, type SetPosition } from './pointModel';
import { summarize } from './moments';

// types
import type { Score, Set } from '@Types/tournamentTypes';

/** where a match stands: sets won, the set in play, and an estimate of the points already played */
export type ScorePosition = {
  setsWon: [number, number];
  /** the set in play, or undefined between sets */
  position?: SetPosition;
  /** the points played so far: counted where the score records them, estimated from games where it does not */
  played: number;
  /** whether the current game's points came from the score */
  hasPoints: boolean;
};

const TENNIS_POINTS: Record<string, number> = { '0': 0, '15': 1, '30': 2, '40': 3, A: 4, AD: 4 };

/** a game score ('30', 'A', 2) as points won in the game, or undefined */
function pointsOf(value: number | string | undefined): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).toUpperCase();
  if (text in TENNIS_POINTS) return TENNIS_POINTS[text];
  const count = Number(text);
  return Number.isInteger(count) && count >= 0 ? count : undefined;
}

function gamePoints(score: Score | undefined, set: Set | undefined): [number, number] | undefined {
  const a = pointsOf(set?.side1PointScore ?? score?.side1PointScore);
  const b = pointsOf(set?.side2PointScore ?? score?.side2PointScore);
  return a === undefined || b === undefined ? undefined : [a, b];
}

/** the side ahead, for a set the rule says is won */
const leader = (a: number, b: number): 'A' | 'B' => (a > b ? 'A' : 'B');

const raceWon = (a: number, b: number, to: number, margin: number) =>
  (a >= to && a - b >= margin) || (b >= to && b - a >= margin);

type SetReading = { winner?: 'A' | 'B'; played: number; position: SetPosition };

/** a stored set read against the rule that governs it: complete or not by the rule, not by `winningSide` */
function readStandard(rule: Extract<SegmentRule, { kind: 'standard' }>, set: Set, context: ModelContext): SetReading {
  const a = set.side1Score ?? 0;
  const b = set.side2Score ?? 0;
  const ta = set.side1TiebreakScore;
  const tb = set.side2TiebreakScore;
  const at = rule.tiebreak?.at;
  const tiebreakReached = at !== undefined && Math.min(a, b) >= at;
  const tiebreakWon = !!rule.tiebreak && tiebreakReached && Math.max(a, b) === at + 1;
  const gameLength = summarize(game(rule.game, true, context)).mean;
  const tiebreakLength = rule.tiebreak ? summarize(race(rule.tiebreak.race, 0.5)(0, 0)).mean : 0;
  const recordedTiebreak = ta !== undefined && tb !== undefined ? ta + tb : undefined;
  const ordinaryGames = a + b - (tiebreakWon ? 1 : 0);
  const tiebreakPlayed = tiebreakWon ? (recordedTiebreak ?? tiebreakLength) : (recordedTiebreak ?? 0);
  const played = ordinaryGames * gameLength + tiebreakPlayed;
  const won = tiebreakWon || (Math.max(a, b) >= rule.setTo && Math.abs(a - b) >= rule.winBy);
  const winner = won ? leader(a, b) : undefined;
  const inTiebreak = !won && tiebreakReached && a === b;
  const position: SetPosition = {
    games: [a, b],
    ...(inTiebreak && ta !== undefined && tb !== undefined ? { tiebreak: [ta, tb] as [number, number] } : {}),
  };
  return { winner, played, position };
}

function readTiebreakOnly(rule: Extract<SegmentRule, { kind: 'tiebreakOnly' }>, set: Set): SetReading {
  const a = set.side1TiebreakScore ?? set.side1Score ?? 0;
  const b = set.side2TiebreakScore ?? set.side2Score ?? 0;
  const won = raceWon(a, b, rule.race.to, rule.race.margin);
  return {
    winner: won ? leader(a, b) : undefined,
    played: a + b,
    position: { games: [0, 0], tiebreak: [a, b] },
  };
}

function readSet(rule: SegmentRule, set: Set, context: ModelContext): SetReading {
  if (rule.kind === 'standard') return readStandard(rule, set, context);
  if (rule.kind === 'tiebreakOnly') return readTiebreakOnly(rule, set);
  throw new UnmodelledSegment(rule.kind);
}

/** a score read against its format, set by set */
export function readScorePosition(match: MatchRule, score: Score | undefined, context: ModelContext): ScorePosition {
  const sets = [...(score?.sets ?? [])].sort((x, y) => (x.setNumber ?? 0) - (y.setNumber ?? 0));
  const setsWon: [number, number] = [0, 0];
  let played = 0;
  for (const set of sets) {
    const rule = ruleForSet(match, setsWon[0] + setsWon[1] + 1, setsWon);
    const reading = readSet(rule, set, context);
    played += reading.played;
    if (!reading.winner) {
      const points = reading.position.tiebreak ? undefined : gamePoints(score, set);
      if (points) played += points[0] + points[1];
      return {
        setsWon,
        position: { ...reading.position, ...(points ? { points } : {}) },
        played,
        hasPoints: !!points,
      };
    }
    setsWon[reading.winner === 'A' ? 0 : 1] += 1;
  }
  return { setsWon, played, hasPoints: false };
}
