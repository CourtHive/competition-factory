import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { COMPASS, MAIN, PLAY_OFF, QUALIFYING } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_ROUND_NAMING } from '@Constants/policyConstants';

const drawId = 'compass';

// a COMPASS draw: East is MAIN, every other direction is PLAY_OFF.
// The policy is attached as an integrator attaches it: the mock's own `policyDefinitions` would not do, because
// `generateTournamentRecord` returns its record through `definedAttributes`, which drops every '' value in it.
function compassRoundNames(stageConstants?: Record<string, string>) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 32 }],
    setState: true,
  });
  if (stageConstants) {
    const policyDefinitions = { [POLICY_TYPE_ROUND_NAMING]: { policyName: 'stage constants', stageConstants } };
    const result = tournamentEngine.attachPolicies({ policyDefinitions });
    expect(result.success).toEqual(true);
    // stored as written, the empty string included
    const { appliedPolicies } = tournamentEngine.getTournament().tournamentRecord;
    expect(appliedPolicies[POLICY_TYPE_ROUND_NAMING].stageConstants).toEqual(stageConstants);
  }

  const { structures } = tournamentEngine.getEvent({ drawId }).drawDefinition;
  const structureIdOf = (name: string) => structures.find((s: any) => s.structureName === name).structureId;
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const firstRound = (name: string) =>
    matchUps.find((m: any) => m.structureId === structureIdOf(name) && m.roundNumber === 1);

  return { structures, east: firstRound('East'), west: firstRound('West') };
}

it('prefixes PLAY_OFF rounds with P under the default policy', () => {
  const { structures, east, west } = compassRoundNames();

  expect(structures.find((s: any) => s.structureName === 'East').stage).toEqual(MAIN);
  expect(structures.find((s: any) => s.structureName === 'West').stage).toEqual(PLAY_OFF);

  expect(east.roundName).toEqual('E-R32');
  expect(west.roundName).toEqual('P-W-R16');
  expect(west.abbreviatedRoundName).toEqual('P-W-R16');
});

it('prints an empty stage constant as no prefix: a COMPASS West round reads W-, not P-W-', () => {
  const { structures, east, west } = compassRoundNames({ [PLAY_OFF]: '' });

  // the record is unchanged: only the round names are
  expect(structures.find((s: any) => s.structureName === 'West').stage).toEqual(PLAY_OFF);

  expect(east.roundName).toEqual('E-R32');
  expect(west.roundName).toEqual('W-R16');
  expect(west.abbreviatedRoundName).toEqual('W-R16');

  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const prefixed = matchUps.filter((m: any) => m.roundName?.startsWith('P-'));
  expect(prefixed).toEqual([]);
});

it('falls back to the stage initial for a stage the policy does not name', () => {
  // the policy names only QUALIFYING, so PLAY_OFF keeps its initial
  const { west } = compassRoundNames({ [QUALIFYING]: 'Q' });
  expect(west.roundName).toEqual('P-W-R16');
});

it('prints a named stage constant as written', () => {
  const { west } = compassRoundNames({ [PLAY_OFF]: 'PO' });
  expect(west.roundName).toEqual('PO-W-R16');
});
