import { findTarget, play, PLAIN_BYE_ARRIVALS } from '@Tests/testHarness/outcome/directionFixtures';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { setSubscriptions } from '@Global/state/globalState';

import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types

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

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.teamByes.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

// Prepare TEAM line-ups once: pair participants can receive fresh ids during the public setup.
describe('C20 deciding TEAM lines send their loser through BYEs', () => {
  it.each(PLAIN_BYE_ARRIVALS.filter(([, scenario]) => !!scenario.drawProfile.eventType))('%s', (_label, scenario) => {
    setClock('2026-10-25T00:00:00.000Z');
    setSubscriptions({ subscriptions: {} });
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ ...scenario.drawProfile, drawId: 'd' }],
      nonRandom: 1,
      setState: true,
    });
    if (scenario.policyDefinitions) tournamentEngine.attachPolicies({ policyDefinitions: scenario.policyDefinitions });
    expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' }).success).toEqual(
      true,
    );
    const step = scenario.steps[0];
    for (const singlesLine of [0, 1, 2]) {
      expect(
        tournamentEngine.setMatchUpStatus({
          drawId: 'd',
          matchUpId: findTarget({ ...step.target, singlesLine }),
          outcome: step.outcome,
        }).success,
      ).toEqual(true);
    }
    const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const lineScenario = { ...scenario, steps: [{ ...step, target: { ...step.target, singlesLine: 3 } }] };
    const v1 = play(lineScenario, { prepared });
    const compared = play(lineScenario, { prepared });

    expect(v1.results.every((result: any) => result.success)).toEqual(true);
    expect(compared.v1Writes).toEqual(0);

    expect(compared.results).toEqual(v1.results);
    expect(compared.record).toEqual(v1.record);
    expect(compared.notices).toEqual(v1.notices);
  });
});
