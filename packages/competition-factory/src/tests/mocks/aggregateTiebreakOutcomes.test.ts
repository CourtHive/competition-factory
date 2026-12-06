import { aggregateIsLevel, generateOutcome } from '@Generators/simulation/generateOutcome';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { createSeededRandom } from '@Tools/prng';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED, DEFAULTED } from '@Constants/matchUpStatusConstants';

const SEEDS = 200;
const SET_FIELDS = ['side1Score', 'side2Score', 'side1TiebreakScore', 'side2TiebreakScore'];

function outcomeOf({ matchUpFormat, seed, ...rest }: { matchUpFormat: string; seed: number; [key: string]: any }) {
  const result: any = generateOutcome({ matchUpFormat, random: createSeededRandom(seed), ...rest });
  expect(result.error, `${matchUpFormat} seed ${seed}`).toBeUndefined();
  return result.outcome;
}

const noNaN = (outcome: any) =>
  !outcome.score.scoreStringSide1.includes('NaN') &&
  outcome.score.sets.every((set) =>
    SET_FIELDS.every((field) => set[field] === undefined || Number.isFinite(set[field])),
  );

const analysisOf = (outcome: any, matchUpFormat: string) =>
  analyzeMatchUp({ matchUp: { score: outcome.score, winningSide: outcome.winningSide, matchUpFormat }, matchUpFormat });

// An aggregate of tiebreak-only sets is won on total tiebreak points. Generated outcomes totalled the game fields, which
// a tiebreak-only set leaves empty: the totals were always level, the winner was a coin toss, and breaking the "tie"
// added to an absent game score, writing NaN.
describe('aggregate tiebreak-only sets', () => {
  // formats in cells the scoring conformance matrix already classifies (formatMatrix.test.ts harvests test files)
  const FORMATS = ['SET3XA-S:TB10', 'SET2XA-S:TB7', 'SET4XA-S:TB10'];

  for (const matchUpFormat of FORMATS) {
    it(`${matchUpFormat}: the side with more points wins and nothing is NaN`, () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const outcome = outcomeOf({ matchUpFormat, seed, matchUpStatusProfile: {} });
        const label = `${matchUpFormat} seed ${seed} ${outcome.score.scoreStringSide1}`;
        expect(outcome.matchUpStatus).toEqual(COMPLETED);
        expect(noNaN(outcome), label).toEqual(true);
        const analysis = analysisOf(outcome, matchUpFormat);
        expect(analysis.calculatedWinningSide, label).toEqual(outcome.winningSide);
        expect(analysis.validMatchUpOutcome, label).toEqual(true);
      }
    });

    it(`${matchUpFormat}: a requested winner wins on points`, () => {
      for (const winningSide of [1, 2]) {
        for (let seed = 1; seed <= SEEDS / 2; seed++) {
          const outcome = outcomeOf({ matchUpFormat, seed, winningSide, matchUpStatusProfile: {} });
          const label = `${matchUpFormat} side ${winningSide} seed ${seed} ${outcome.score.scoreStringSide1}`;
          expect(outcome.winningSide).toEqual(winningSide);
          expect(noNaN(outcome), label).toEqual(true);
          const analysis = analysisOf(outcome, matchUpFormat);
          expect(analysis.calculatedWinningSide, label).toEqual(winningSide);
          expect(analysis.validMatchUpOutcome, label).toEqual(true);
        }
      }
    });
  }
});

// A default with a score stops in an unfinished set. A set with no tiebreak threshold (an advantage set, or a
// tiebreak-only set) scored it from an undefined bound, writing NaN-NaN.
describe('an incomplete set with no tiebreak threshold', () => {
  it.each(['SET3-S:6', 'SET5-S:6', 'SET3-S:TB10', 'SET3-S:6/TB7-F:TB10'])('%s', (matchUpFormat) => {
    for (let seed = 1; seed <= SEEDS / 4; seed++) {
      const outcome = outcomeOf({
        matchUpStatusProfile: { [DEFAULTED]: 100 },
        defaultWithScorePercent: 100,
        matchUpFormat,
        seed,
      });
      const label = `${matchUpFormat} seed ${seed} ${outcome.score.scoreStringSide1}`;
      expect(outcome.matchUpStatus).toEqual(DEFAULTED);
      expect(outcome.score.sets.length, label).toBeGreaterThan(0);
      expect(noNaN(outcome), label).toEqual(true);
    }
  });

  it('a tiebreak-only set keeps its points in the tiebreak fields', () => {
    for (let seed = 1; seed <= SEEDS / 4; seed++) {
      const outcome = outcomeOf({
        matchUpStatusProfile: { [DEFAULTED]: 100 },
        defaultWithScorePercent: 100,
        matchUpFormat: 'SET1-S:TB10',
        seed,
      });
      const [set] = outcome.score.sets;
      expect(set.side1Score).toBeUndefined();
      expect(set.side1TiebreakScore).toBeLessThan(10);
      expect(set.side2TiebreakScore).toBeLessThan(10);
    }
  });
});

// A level aggregate goes to its decider. Levelness was read from the game fields, which a tiebreak-only set leaves
// empty, so every tiebreak-only aggregate read as level and was handed to the decider whatever its points. The format
// is given as its parsed form (three aggregated tiebreak sets to 10, then a deciding tiebreak to 1): the helper reads
// only the parsed format, and nothing here is scored.
describe('a tiebreak-only aggregate is level only on level points', () => {
  const parsedFormat = {
    finalSetFormat: { tiebreakSet: { tiebreakTo: 1 } },
    setFormat: { tiebreakSet: { tiebreakTo: 10 } },
    aggregate: true,
    exactly: 3,
  };
  const tiebreakSet = (setNumber: number, side1TiebreakScore: number, side2TiebreakScore: number) => ({
    winningSide: side1TiebreakScore > side2TiebreakScore ? 1 : 2,
    side1TiebreakScore,
    side2TiebreakScore,
    setNumber,
  });

  it('is not level when one side has more points', () => {
    const sets = [tiebreakSet(1, 10, 7), tiebreakSet(2, 4, 10), tiebreakSet(3, 10, 8)];
    expect(aggregateIsLevel(sets, parsedFormat)).toEqual(false);
  });

  it('is level when the points are level', () => {
    const sets = [tiebreakSet(1, 10, 7), tiebreakSet(2, 5, 10), tiebreakSet(3, 10, 8)];
    expect(aggregateIsLevel(sets, parsedFormat)).toEqual(true);
  });

  it('reads games for a set with games', () => {
    const timed = { setFormat: { timed: true, minutes: 10 }, aggregate: true, exactly: 2 };
    const sets = [
      { setNumber: 1, side1Score: 12, side2Score: 9, winningSide: 1 },
      { setNumber: 2, side1Score: 8, side2Score: 11, winningSide: 2 },
    ];
    expect(aggregateIsLevel(sets, timed)).toEqual(true);
    expect(aggregateIsLevel([sets[0]], timed)).toEqual(false);
  });
});
