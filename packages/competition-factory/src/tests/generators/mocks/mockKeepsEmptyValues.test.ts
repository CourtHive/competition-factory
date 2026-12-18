import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { POLICY_TYPE_ROUND_NAMING } from '@Constants/policyConstants';
import { COMPASS, PLAY_OFF } from '@Constants/drawDefinitionConstants';

// The mock returns the record as built: an empty string is a value, and a policy that sets one keeps it, as a policy
// attached to a record the engine builds or loads does.
it('keeps an empty string in a policy attached by the mock', () => {
  const stageConstants = { [PLAY_OFF]: '' };
  const result = mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_ROUND_NAMING]: { policyName: 'no play-off prefix', stageConstants } },
    drawProfiles: [{ drawId: 'c', drawType: COMPASS, drawSize: 16 }],
    setState: true,
  });
  expect(result.success).toEqual(true);

  // in the returned record and in the one the engine holds
  expect(result.tournamentRecord?.appliedPolicies?.[POLICY_TYPE_ROUND_NAMING]?.stageConstants).toEqual(stageConstants);
  const { tournamentRecord } = tournamentEngine.getTournament();
  expect(tournamentRecord.appliedPolicies[POLICY_TYPE_ROUND_NAMING].stageConstants).toEqual(stageConstants);

  // and it takes effect: a COMPASS West round has no play-off prefix
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const west = matchUps.find((m: any) => m.structureName === 'West' && m.roundNumber === 1);
  expect(west.roundName).toEqual('W-Quarterfinal');
});

it('still leaves an undefined result attribute out of the result', () => {
  const result: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] });
  expect(result.success).toEqual(true);
  expect('scheduledRounds' in result).toEqual(false);
  expect('scenarioResult' in result).toEqual(false);
});
