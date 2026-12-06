import type { LinePointAward, NamedPointAward, PointAward } from '@Types/rankingTypes';
import type { GroupInfo } from '@Types/factoryTypes';
import { describe, expectTypeOf, it } from 'vitest';

describe('award and group info shapes match what the queries return', () => {
  it('admits a team line award, which carries linePoints and no position breakdown', () => {
    const lineAward: NamedPointAward = {
      participantId: 'p1',
      drawId: 'd1',
      eventType: 'TEAM',
      linePoints: 3,
      collectionPosition: 1,
      participantName: 'Player One',
    };
    expectTypeOf(lineAward).toMatchTypeOf<NamedPointAward>();
    expectTypeOf<LinePointAward>().not.toHaveProperty('points');
    expectTypeOf<PointAward>().toHaveProperty('points');
  });

  it('lets the privacy policy strip participantId from a group entry', () => {
    const groupInfo: GroupInfo = { g1: { participantName: 'Group' } };
    expectTypeOf(groupInfo.g1.participantId).toEqualTypeOf<string | undefined>();
  });
});
