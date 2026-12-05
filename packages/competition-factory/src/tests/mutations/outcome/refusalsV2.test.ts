import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { defined } from '@Tests/helpers/defined';
import { authoredScenarios } from '../../testHarness/corpus/authoredSources';
import { buildOutcomeView, refuseOutcome } from '@Mutate/matchUps/outcome';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { INVALID_VALUES, MISSING_MATCHUP_ID } from '@Constants/errorConditionConstants';
import { CANCELLED } from '@Constants/matchUpStatusConstants';

it('rows 1 to 5 are decided on the request alone, before the draw is consulted', () => {
  const flags = { propagateRetirementAsExit: false };
  const view = buildOutcomeView({ request: { flags } });
  expect(refuseOutcome({ flags }, view)?.code).toEqual(MISSING_MATCHUP_ID.code);
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
  const drawDefinition = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0];
  const matchUpId = defined(matchUpsOf(defined(drawDefinition.structures, 'structures')[0]), 'matchUps')[0].matchUpId;
  const request = { matchUpId, matchUpStatus: CANCELLED, winningSide: 1, flags } as const;
  const refusal = refuseOutcome(request, buildOutcomeView({ tournamentRecord, drawDefinition, request }));
  expect(refusal).toMatchObject({ code: INVALID_VALUES.code, row: 5 });
});

it('every authored scenario returns the expected result code at every step', () => {
  const scenarios = authoredScenarios();
  expect(scenarios.length).toBeGreaterThanOrEqual(7);
  const answers: string[] = [];
  for (const scenario of scenarios) {
    tournamentEngine.reset();
    tournamentEngine.setState(scenario.initialRecord);
    for (const directive of scenario.directives) {
      const result = tournamentEngine.executionQueue([directive]);
      answers.push(`${scenario.scenarioId}: ${result.error?.code ?? 'ok'}`);
    }
  }
  expect(answers).toEqual(scenarios.flatMap((s) => s.expected.map((e) => `${s.scenarioId}: ${e}`)));
});
