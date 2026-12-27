import { setSubscriptions } from '@Global/state/globalState';
import { BYE } from '@Constants/matchUpStatusConstants';
import tournamentEngine from '@Engines/syncEngine';

import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClock } from '@Tools/clock';
import {
  findTarget,
  retired,
  CARRIED,
  R1,
  play,
  PENDING_WINNERS,
  pendingWinnerIsOwned,
  PLAIN_BYE_ARRIVALS,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import type { Scenario } from '@Tests/testHarness/outcome/directionFixtures';
import { COMPASS } from '@Constants/drawDefinitionConstants';

vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { v1Writes } = await import('@Tests/testHarness/outcome/directionCounter');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.plainByes.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function expectLoserThroughByes(scenario: Scenario, minimum = 1) {
  const played = play(scenario, { checkSteps: true });
  expect(played.v1Writes).toBe(0);
  const [step] = scenario.steps;
  const sourceId = findTarget(step.target);
  const matches = tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps;
  const source = matches.find((match) => match.matchUpId === sourceId)!;
  const loser = source.sides?.find((side) => side.sideNumber !== step.outcome.winningSide)?.participantId;
  expect(loser).toBeTruthy();
  let id = source.loserMatchUpId;
  const visited = new Set<string>();
  while (id) {
    expect(visited.has(id)).toBe(false);
    const match = matches.find((candidate) => candidate.matchUpId === id)!;
    expect(match.sides?.map((side) => side.participantId)).toContain(loser);
    if (match.matchUpStatus !== BYE) break;
    visited.add(id);
    id = match.winnerMatchUpId;
  }
  expect(visited.size).toBeGreaterThanOrEqual(minimum);
}

describe('a plain loser advances through each linked BYE', () => {
  it.each(PLAIN_BYE_ARRIVALS)('%s', (_label, scenario) => expectLoserThroughByes(scenario));

  it('a retirement carrying no exit sends its loser through two BYEs', () => {
    expectLoserThroughByes(
      {
        drawProfile: { drawSize: 16, participantsCount: 10, drawType: COMPASS },
        steps: [{ target: R1(2, 'East'), outcome: retired(1), params: CARRIED }],
      },
      2,
    );
  });

  it.each(PENDING_WINNERS.filter(([, scenario]) => !pendingWinnerIsOwned(scenario) && !scenario.policyDefinitions))(
    '%s',
    (_label, scenario) => expectLoserThroughByes(scenario),
  );
});
