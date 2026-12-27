import { fedSeatReceiptKey, recordedExitReceiptKey, sideOfFedSeatKey } from '@Helpers/drawTopology/feederReceipts';
import { projectExitReceiptSides } from '@Query/matchUps/exitReceiptSides';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import type { Structure } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { expect, it } from 'vitest';

const context = { tournamentId: 't', eventId: 'e', drawId: 'd', structureId: 'main' };
const receiver: HydratedMatchUp = {
  ...context,
  matchUpId: 'final',
  roundNumber: 2,
  roundPosition: 1,
  feedRound: true,
  hasFedDrawPosition: true,
  drawPositions: [2, 4],
  sides: [
    { sideNumber: 1, drawPosition: 2 },
    { sideNumber: 2, drawPosition: 4 },
  ],
};
const donor: HydratedMatchUp = {
  ...context,
  matchUpId: 'semi',
  roundNumber: 1,
  roundPosition: 1,
  winnerMatchUpId: receiver.matchUpId,
  drawPositions: [1, 2],
};
const structure: Structure = { structureId: context.structureId, matchUps: [donor, receiver] };
const direct = fedSeatReceiptKey(context.structureId, 4);

it('a direct placement and an incoming winner keep distinct receipts when the occupied sides change', () => {
  const key = (side: number) => recordedExitReceiptKey([donor, receiver], receiver.matchUpId, side);
  expect(key(1)).toBe(JSON.stringify(['winner', context.structureId, donor.matchUpId]));
  expect(key(2)).toBe(direct);
  const arrived = { sourceMatchUpId: donor.matchUpId, matchUpStatus: WALKOVER } as const;
  const placed = { sourceMatchUpId: receiver.matchUpId, matchUpStatus: WALKOVER } as const;
  const stored = { [key(1)]: arrived, [direct]: placed };
  const target = {
    ...receiver,
    sides: [
      { sideNumber: 1, drawPosition: 4 },
      { sideNumber: 2, drawPosition: 2 },
    ],
    sideExitProvenance: stored,
  };
  projectExitReceiptSides(target, structure);
  expect(target.sideExitProvenance).toStrictEqual({ 1: placed, 2: arrived });
  expect(Object.keys(stored)).toEqual([key(1), direct]);
});

it('a position alone cannot make a missing, linked or foreign seat a direct placement', () => {
  expect(sideOfFedSeatKey(direct, receiver, structure)).toBe(2);
  expect(sideOfFedSeatKey(direct, { ...receiver, drawPositions: [2] }, structure)).toBeUndefined();
  expect(sideOfFedSeatKey(fedSeatReceiptKey(context.structureId, 2), receiver, structure)).toBeUndefined();
  expect(sideOfFedSeatKey(fedSeatReceiptKey('other', 4), receiver, structure)).toBeUndefined();
  expect(sideOfFedSeatKey(direct, receiver, { ...structure, structureId: 'other' })).toBeUndefined();
  expect(sideOfFedSeatKey('2', receiver, structure)).toBeUndefined();
});
