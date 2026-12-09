import competitionEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, test } from 'vitest';

// Unlinking down to a single tournament used to leave that record with `linkedTournamentIds: [ownId]`.
// A record linked to nothing but itself is linked to nothing, so the attribute is cleared.

const recordOf = (tournamentId: string) => competitionEngine.getTournament({ tournamentId }).tournamentRecord;

test('a record left linked only to itself is cleared, not kept as [ownId]', () => {
  const ids = ['t1', 't2', 't3'];
  const records = ids.map(
    (tournamentId) => mocksEngine.generateTournamentRecord({ tournamentAttributes: { tournamentId } }).tournamentRecord,
  );
  competitionEngine.setState(records);
  expect(competitionEngine.linkTournaments().success).toBe(true);

  // three linked: removing one leaves the other two linked to each other, ids included
  expect(competitionEngine.unlinkTournament({ tournamentId: 't3' }).success).toBe(true);
  expect(recordOf('t1').linkedTournamentIds).toEqual(['t1', 't2']);
  expect(recordOf('t2').linkedTournamentIds).toEqual(['t1', 't2']);
  expect(recordOf('t3').linkedTournamentIds).toBeUndefined();

  // two linked: removing one leaves the other linked to nothing
  expect(competitionEngine.unlinkTournament({ tournamentId: 't2' }).success).toBe(true);
  expect(recordOf('t1').linkedTournamentIds).toBeUndefined();
  expect(recordOf('t2').linkedTournamentIds).toBeUndefined();

  const { linkedTournamentIds } = competitionEngine.getLinkedTournamentIds();
  expect(linkedTournamentIds).toEqual({ t1: [], t2: [], t3: [] });
});
