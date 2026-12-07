import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

it('refuses a matchUp filter value the filter cannot read, at the public boundary', () => {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });

  let result: any = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { stageSequences: ['abc'] } });
  expect(result.error).toEqual(INVALID_VALUES);
  result = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: 1 } });
  expect(result.error).toEqual(INVALID_VALUES);
  result = tournamentEngine.allTournamentMatchUps({ contextFilters: { readyToScore: 'yes' } });
  expect(result.error).toEqual(INVALID_VALUES);

  // a readable filter still applies, and a numeric stage sequence passes the check
  result = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } });
  expect(result.matchUps.length).toEqual(4);
  result = tournamentEngine.allTournamentMatchUps({ contextFilters: { stageSequences: ['1'] } });
  expect(result.error).toBeUndefined();
});
