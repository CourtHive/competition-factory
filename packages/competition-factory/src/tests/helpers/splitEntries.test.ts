import { SPLIT_LEVEL_BASED, SPLIT_SHUTTLE, SPLIT_WATERFALL } from '@Constants/flightConstants';
import { splitEntries } from '@Helpers/entries/splitEntries';
import { describe, expect, it } from 'vitest';

const ranked = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

describe('without capacities every entry is placed', () => {
  it.each([
    [
      SPLIT_WATERFALL,
      [
        [1, 4, 7],
        [2, 5, 8],
        [3, 6],
      ],
    ],
    [
      SPLIT_SHUTTLE,
      [
        [1, 6, 7],
        [2, 5, 8],
        [3, 4],
      ],
    ],
    [
      SPLIT_LEVEL_BASED,
      [
        [1, 2, 3],
        [4, 5, 6],
        [7, 8],
      ],
    ],
  ])('%s', (splitMethod, groups) => {
    expect(splitEntries({ entries: ranked(8), groupsCount: 3, splitMethod })).toEqual({ groups, overflow: [] });
  });
});

describe('with capacities a full group is passed over', () => {
  it.each([
    // the first group is full after 1, so 4 goes to the second
    [SPLIT_WATERFALL, [[1], [2, 4, 6], [3, 5]]],
    // the way back starts at the last group
    [SPLIT_SHUTTLE, [[1], [2, 5, 6], [3, 4]]],
    // as even as the capacities allow
    [SPLIT_LEVEL_BASED, [[1], [2, 3, 4], [5, 6]]],
  ])('%s', (splitMethod, groups) => {
    const split = splitEntries({ entries: ranked(6), capacities: [1, 3, 2], groupsCount: 3, splitMethod });
    expect(split).toEqual({ groups, overflow: [] });
  });

  it.each([SPLIT_WATERFALL, SPLIT_SHUTTLE, SPLIT_LEVEL_BASED])(
    '%s returns the lowest entries beyond the combined capacity',
    (splitMethod) => {
      const { groups, overflow } = splitEntries({
        entries: ranked(7),
        capacities: [2, 0, 3],
        groupsCount: 3,
        splitMethod,
      });
      expect(overflow).toEqual([6, 7]);
      expect(groups.map((group) => group.length)).toEqual([2, 0, 3]);
      expect(groups.flat().sort((a, b) => a - b)).toEqual(ranked(5));
    },
  );

  it('levels the groups when there is room to spare', () => {
    const { groups } = splitEntries({ entries: ranked(6), capacities: [4, 4, 4], groupsCount: 3 });
    expect(groups).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
  });
});
