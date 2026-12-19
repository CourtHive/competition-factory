import { propagateLoserLineUp } from '@Mutate/matchUps/drawPositions/directLoser';
import { ensuredDualSides } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { loserLineUpCarry } from '@Mutate/matchUps/outcome/plan/teamPlan';
import { expect, it } from 'vitest';

// constants and types
import type { MatchUp, Side } from '@Types/tournamentTypes';

it('removes stale position fields on a retained side and keeps unrelated details', () => {
  const rawSides = [
    {
      sideNumber: 1,
      displaySideNumber: 2,
      drawPosition: 3,
      notes: 'retained',
      lineUp: [{ participantId: 'departed' }],
    },
  ];
  const sides = ensuredDualSides({ contextSides: [{ sideNumber: 1 }], rawSides });
  expect(sides).toStrictEqual([{ sideNumber: 1, notes: 'retained' }]);
  expect(rawSides[0].drawPosition).toBe(3);
});

it('skips a malformed saved loser lineup and leaves the seated team alone', () => {
  const sides = [{ sideNumber: 2, lineUp: {} }] as Side[];
  const loserMatchUp: MatchUp = {
    matchUpId: 'arrival',
    drawPositions: [1],
    roundNumber: 1,
    sides: [{ sideNumber: 1, lineUp: [{ participantId: 'original' }] }],
  };
  const dualMatchUp = { matchUpId: 'source', roundPosition: 1, sides };
  const before = structuredClone(loserMatchUp);
  propagateLoserLineUp({
    dualMatchUp,
    loserMatchUp,
    projectedWinningSide: 1,
    loserParticipantId: 'team',
    targetStructureId: 'lower',
    matchUpsMap: { drawMatchUps: [loserMatchUp] },
    drawDefinition: {
      drawId: 'draw',
      structures: [
        {
          structureId: 'lower',
          matchUps: [loserMatchUp],
          positionAssignments: [{ drawPosition: 1, participantId: 'team' }],
        },
      ],
    },
  });
  expect(loserMatchUp).toStrictEqual(before);

  const args = {
    winningSide: 1,
    dual: {
      direction: { loser: { arrives: true, matchUpId: 'arrival' } },
      view: { inContextDrawMatchUps: [dualMatchUp, loserMatchUp] },
    },
    line: { dualMatchUpId: 'source', dualRewrite: { sidesInContext: sides } },
  } as Parameters<typeof loserLineUpCarry>[0];
  expect(loserLineUpCarry(args)).toBe(false);
});
