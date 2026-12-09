import { createSeededRandom } from '@Tools/prng';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and fixtures
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { DEFAULTED, INCOMPLETE } from '@Constants/matchUpStatusConstants';

/**
 * The scores generateOutcome draws from a fixed seed, for every matchUp format the simulation tests generate with and
 * for tiebreak-only sets: a change to set generation that moves any draw shows here, format by format.
 */
const MATCHUP_FORMATS = [
  FORMAT_STANDARD,
  'SET1-S:4/TB7',
  'SET1-S:5/TB9@4',
  'SET1-S:5WB1',
  'SET1-S:6/TB7',
  'SET1-S:P1',
  'SET1-S:P31',
  'SET1-S:P32',
  'SET1-S:P32DP',
  'SET1-S:P32WB2',
  'SET1-S:P4',
  'SET1-S:P4DP',
  'SET1-S:P4WB3',
  'SET1-S:T20',
  'SET1-S:TB10',
  'SET1-S:TB12',
  'SET1A-S:T10',
  'SET2XA-S:T10',
  'SET2XA-S:TB7',
  'SET3-S:4/TB7',
  'SET3-S:6',
  'SET3-S:6/TB10',
  'SET3-S:6/TB12',
  'SET3-S:6/TB7-F:TB10',
  'SET3-S:6/TB7-F:TB10NOAD',
  'SET3-S:6/TB9',
  'SET3-S:T20',
  'SET3-S:TB1',
  'SET3-S:TB10',
  'SET3-S:TB7',
  'SET3X-S:T10',
  'SET3XA-S:T10',
  'SET3XA-S:T10-F:TB1',
  'SET3XA-S:T10-F:TB1NOAD',
  'SET3XA-S:TB10',
  'SET4XA-S:T10',
  'SET4XA-S:TB10',
  'SET5-S:6',
  'SET5-S:6/TB7',
  'INN4XA-S:O3',
  'INN4XA-S:O3-M:T50',
  'HAL2XA-S:T40P-O:1/T10P',
  'HAL2XA-S:T45P-O:2/T15P-F:T10P',
  'HAL2XA-S:T45P-O:2X/T15P-F:SO5',
  'HAL2XA-S:T45P-O:2X/T15P-F:TB1',
  'PER3XA-S:T20P-O:1SD/T5P-F:TB1',
  'PER3XA-S:T20P-O:USD/T20P',
  'QTR4XA-S:T12P-O:U/T5P',
];

// completed (either winner, or a forced one), unfinished, and defaulted with a score: each set generator's paths
const VARIANTS: {
  winningSide?: number;
  matchUpStatusProfile: Record<string, number>;
  defaultWithScorePercent?: number;
}[] = [
  { matchUpStatusProfile: {} },
  { matchUpStatusProfile: {}, winningSide: 1 },
  { matchUpStatusProfile: {}, winningSide: 2 },
  { matchUpStatusProfile: { [INCOMPLETE]: 100 } },
  { matchUpStatusProfile: { [DEFAULTED]: 100 }, defaultWithScorePercent: 100 },
];

const DRAWS_PER_VARIANT = 6;

type DrawnSet = {
  side1TiebreakScore?: number;
  side2TiebreakScore?: number;
  side1Score?: number;
  side2Score?: number;
  winningSide?: number;
};

/** one set as `games-games(tiebreak-tiebreak)>winner`, every field written as drawn (`undefined` included) */
const setString = ({ side1Score, side2Score, side1TiebreakScore, side2TiebreakScore, winningSide }: DrawnSet) =>
  `${side1Score}-${side2Score}(${side1TiebreakScore}-${side2TiebreakScore})>${winningSide}`;

describe('generateOutcome from a fixed seed', () => {
  it.each(MATCHUP_FORMATS)('%s', (matchUpFormat) => {
    const random = createSeededRandom(20261208);
    const drawn = VARIANTS.flatMap((variant) =>
      Array.from({ length: DRAWS_PER_VARIANT }, () => {
        const { outcome, error } = mocksEngine.generateOutcome({ ...variant, matchUpFormat, random });
        if (error) return error.code;
        const { score, winningSide, matchUpStatus } = outcome;
        const sets: DrawnSet[] = score?.sets ?? [];
        return `${matchUpStatus} ${winningSide}: ${sets.map(setString).join(' ')}`;
      }),
    );
    expect(drawn).toMatchSnapshot();
  });
});
