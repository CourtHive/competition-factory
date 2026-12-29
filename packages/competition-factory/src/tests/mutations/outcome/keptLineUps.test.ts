import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'kept-line-ups';

afterEach(() => vi.restoreAllMocks());

const dual = (roundNumber: number, roundPosition: number) =>
  defined(
    (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find(
      (m) =>
        m.tieMatchUps &&
        m.structureName === 'Main' &&
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition,
    ),
  );
const players = () =>
  dual(2, 1)
    .sides?.find((side) => side.sideNumber === 1)
    ?.lineUp?.map((player) => player.participantId);

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = playFixtureResult({ propagateExitStatus: true, matchUpId, outcome, drawId });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

// The team stays in the next round while the way it got there is corrected, so its players there are still the ones named.
it.each<[string, MatchUpOutcome[]]>([
  ['a walkover', [{ matchUpStatus: WALKOVER, winningSide: 1 }]],
  ['a default', [{ matchUpStatus: DEFAULTED, winningSide: 1 }]],
  ['a retirement', [{ matchUpStatus: RETIRED, winningSide: 1 }]],
  [
    'a walkover and back',
    [
      { matchUpStatus: WALKOVER, winningSide: 1 },
      { matchUpStatus: RETIRED, winningSide: 1 },
    ],
  ],
])('a team keeps its line-up in the next dual when its win is corrected to %s', (_name, corrections) => {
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
        drawType: FIRST_ROUND_LOSER_CONSOLATION,
        eventType: TEAM,
        drawSize: 8,
        drawId,
      },
    ],
    nonRandom: 41,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const first = dual(1, 1);
  const team = defined(first.sides?.[0].participant);
  enter(first.matchUpId, { winningSide: 1 });
  const chosen = defined(team.individualParticipantIds).slice(0, 3).reverse();
  defined(dual(2, 1).tieMatchUps).forEach((line, index) => {
    const result = engine.assignTieMatchUpParticipantId({
      tieMatchUpId: line.matchUpId,
      participantId: chosen[index],
      sideNumber: 1,
      drawId,
    });
    expect(result.success, JSON.stringify(result.error)).toBe(true);
  });
  expect(players()).toEqual(chosen);

  for (const outcome of corrections) {
    enter(first.matchUpId, outcome);
    expect(dual(1, 1).matchUpStatus).toBe(outcome.matchUpStatus);
    expect(players()).toEqual(chosen);
  }

  // a team that goes takes its line-up along
  enter(first.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(players()).toBeUndefined();
});
