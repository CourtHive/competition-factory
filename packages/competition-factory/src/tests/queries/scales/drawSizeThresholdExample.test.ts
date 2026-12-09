import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

// The "Draw Size Threshold" example of the ranking policy guide (documentation/docs/policies/rankingPolicy.md),
// copied as written there, earns what the guide says it earns.
describe('the guide example of a draw size threshold award', () => {
  // prettier-ignore
  const finishingPositionRanges = { 1: [
    { drawSize: 64, threshold: true, value: 1000 },
    { drawSize: 32, threshold: true, value: 800 },
    { drawSize: 16, threshold: true, value: 500 },
    { value: 300 },
  ] };

  it.each([
    [16, 500],
    [24, 500],
    [32, 800],
    [48, 800],
    [64, 1000],
    [128, 1000],
    [8, 300],
  ])('a draw of %i earns %i', (drawSize, points) => {
    const result = tools.rankings.getAwardPoints({ valueObj: finishingPositionRanges[1], drawSize });
    expect(result).toEqual({ awardPoints: points, awardDefined: true, requireWin: undefined });
  });
});
