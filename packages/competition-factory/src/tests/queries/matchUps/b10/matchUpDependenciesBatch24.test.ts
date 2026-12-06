import { reduceGroupedOrder } from '@Query/matchUps/reduceGroupedOrder';
import { getDrawPositionsRanges } from '@Query/matchUps/getDrawPositionsRanges';
import { describe, expect, it } from 'vitest';

describe('round structure', () => {
  it('reduces a grouped order with equal chunk sums to distinct positions', () => {
    expect(reduceGroupedOrder({ groupedOrder: [1, 4, 2, 3], roundPositionsCount: 2 })).toEqual([1, 2]);
    expect(reduceGroupedOrder({ groupedOrder: [2, 3, 1, 4], roundPositionsCount: 2 })).toEqual([2, 1]);
  });

  it('compares round numbers as numbers when building draw-position ranges (ten rounds)', () => {
    // a position only round 10 holds must not reach round 2's range: '10' < '2' as strings
    const roundProfile: any = { 1: { matchUpsCount: 2, drawPositions: [1, 2, 3, 4] } };
    for (let roundNumber = 2; roundNumber <= 10; roundNumber++)
      roundProfile[roundNumber] = { matchUpsCount: 1, drawPositions: roundNumber === 10 ? [9] : [] };
    const result: any = getDrawPositionsRanges({
      drawDefinition: { drawId: 'synthetic' },
      structureId: 'synthetic',
      roundProfile,
    } as any);
    expect(result.drawPositionsRanges[2][1].drawPositionsRange).toEqual('1-4');
    expect(result.drawPositionsRanges[10][1].drawPositionsRange).toEqual('1-4, 9');
  });
});
