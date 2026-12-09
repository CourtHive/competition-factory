import { unlinkTournaments } from '@Mutate/tournaments/tournamentLinks';
import competitionEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, test } from 'vitest';

test('a successful unlinkTournaments returns success without a stack', () => {
  const { tournamentRecord: first } = mocksEngine.generateTournamentRecord();
  const { tournamentRecord: second } = mocksEngine.generateTournamentRecord();
  const tournamentRecords = { [first.tournamentId]: first, [second.tournamentId]: second };

  competitionEngine.setState(tournamentRecords);
  let result: any = competitionEngine.linkTournaments();
  expect(result.success).toEqual(true);
  result = competitionEngine.unlinkTournaments();
  expect(result.success).toEqual(true);
  expect(result.stack).toBeUndefined();

  // the record-level method, on records that carry no links
  result = unlinkTournaments({ tournamentRecords });
  expect(result).toEqual({ success: true });
});
