import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { SINGLES_MATCHUP } from '@Constants/matchUpTypes';

const tieFormat = (values: { matchUpValue?: number }) => ({
  winCriteria: { valueGoal: 2 },
  collectionDefinitions: [
    { collectionId: 'c1', matchUpType: SINGLES_MATCHUP, matchUpCount: 3, matchUpFormat: 'SET3-S:6/TB7', ...values },
  ],
});

it.each([
  { label: 'valued', values: { matchUpValue: 1 } },
  { label: 'unvalued', values: {} },
])('a $label tieFormat compared with a copy of itself is not different', ({ values }) => {
  const result = tournamentEngine.compareTieFormats({ ancestor: tieFormat(values), descendant: tieFormat(values) });
  expect(result.different).toBe(false);
  expect(result.valueDifference).toEqual(0);
});

it('reports a collection with no value as invalid, and as worth nothing', () => {
  const result = tournamentEngine.compareTieFormats({
    ancestor: tieFormat({ matchUpValue: 1 }),
    descendant: tieFormat({}),
  });
  expect(result.invalid).toEqual([{ collectionId: 'c1' }]);
  expect(result.valueDifference).toEqual(-3);
  expect(result.different).toBe(true);
});
