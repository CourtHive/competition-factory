import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { COMPASS, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * A team result can be all that is ever entered. With automatic scoring turned off for the dual its lines decide
 * nothing: some can be entered and taken back, and the team result remains.
 */
const drawId = 'team-result-by-hand';
const duals = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((matchUp) => matchUp.tieMatchUps);

function enter(matchUpId: string, outcome: MatchUpOutcome, disableAutoCalc?: boolean) {
  const result = engine.setMatchUpStatus({ disableAutoCalc, matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

const score = {
  sets: [{ setNumber: 1, side1Score: 3, side2Score: 1, winningSide: 1 }],
  scoreStringSide1: '3-1',
  scoreStringSide2: '1-3',
};
const BY_HAND: [string, MatchUpOutcome][] = [
  ['a winner', { winningSide: 1 }],
  ['a score', { matchUpStatus: COMPLETED, winningSide: 1, score }],
  ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ['a retirement', { matchUpStatus: RETIRED, winningSide: 1 }],
  ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
];
// none, too few to decide the dual, and enough to decide it for the other team
const LINES: (1 | 2)[][] = [[], [2], [1, 2], [2, 2], [2, 1, 2]];

it.each(
  [SINGLE_ELIMINATION, COMPASS, ROUND_ROBIN].flatMap((drawType) =>
    BY_HAND.flatMap(([name, byHand]) => LINES.map((lines) => ({ drawType, name, byHand, lines }))),
  ),
)('$drawType: $name entered on the dual remains when lines $lines come and go', ({ drawType, byHand, lines }) => {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: {
          winCriteria: { valueGoal: 2 },
          collectionDefinitions: [
            {
              matchUpFormat: 'SET3-S:6/TB7',
              collectionName: 'Singles',
              collectionId: 'singles',
              matchUpType: SINGLES,
              matchUpCount: 3,
              matchUpValue: 1,
            },
          ],
        },
        eventType: TEAM,
        drawSize: 8,
        drawType,
        drawId,
      },
    ],
    nonRandom: 9,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const { matchUpId, tieMatchUps, winnerMatchUpId } = duals()[0];
  const read = () => {
    const [dual, next] = [matchUpId, winnerMatchUpId].map((id) => duals().find((m) => m.matchUpId === id));
    return [
      dual?.matchUpStatus,
      dual?.winningSide,
      dual?.score?.scoreStringSide1,
      next?.drawPositions,
      next?.winningSide,
    ];
  };
  enter(matchUpId, byHand, true);
  const byHandOnly = read();
  expect(byHandOnly[1]).toBe(byHand.winningSide);

  const played = lines.map((winningSide, index) => ({ id: defined(tieMatchUps)[index].matchUpId, winningSide }));
  for (const { id, winningSide } of played) {
    enter(id, { winningSide });
    expect(read()).toEqual(byHandOnly);
  }
  for (const { id } of played) {
    enter(id, { matchUpStatus: TO_BE_PLAYED });
    expect(read()).toEqual(byHandOnly);
  }
});
