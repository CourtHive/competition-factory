import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, DOUBLE_ELIMINATION, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'line-order';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const opening = (roundPosition: number) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find(
        (m) =>
          m.tieMatchUps &&
          ['Main', 'East'].includes(m.structureName ?? '') &&
          m.roundNumber === 1 &&
          m.roundPosition === roundPosition,
      ),
  );
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(
    engine.setMatchUpStatus({ matchUpId, outcome, drawId, policyDefinitions, propagateExitStatus: true }).success,
  ).toBe(true);

const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };

/** A line played in a match an exit had decided is numbered after the lines played before it. */
const cases = [COMPASS, OLYMPIC, DOUBLE_ELIMINATION].flatMap((drawType) =>
  [1, 2, 3, 4].flatMap((played) =>
    ([WALKOVER, DEFAULTED] as const).flatMap((status) => [1, 2].map((side) => ({ drawType, played, status, side }))),
  ),
);
it.each(cases)(
  'numbers the line played in match $played after its $status for side $side ($drawType)',
  ({ drawType, played, status, side }) => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true } as any);
    const line = (index: number) => defined(opening(played).tieMatchUps?.[index]).matchUpId;
    const beside = played % 2 ? played + 1 : played - 1;

    enter(line(2), { winningSide: side });
    enter(opening(played).matchUpId, { matchUpStatus: status, winningSide: side });
    enter(opening(beside).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    enter(line(1), { winningSide: side });
    expect(opening(played).winningSide).toBe(side);
    expect(opening(played).tieMatchUps?.map((m) => m.orderOfFinish)).toEqual([undefined, 2, 1]);
    enter(line(0), { winningSide: 3 - side });
    expect(opening(played).tieMatchUps?.map((m) => m.orderOfFinish)).toEqual([3, 2, 1]);
  },
);
