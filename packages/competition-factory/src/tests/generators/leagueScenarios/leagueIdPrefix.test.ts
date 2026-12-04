import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { TEAM } from '@Constants/participantConstants';

const teamIdsOf = (tournamentRecord) =>
  tournamentRecord.participants.filter((p) => p.participantType === TEAM).map((p) => p.participantId);

it('a league idPrefix names the generated TEAM participants', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    leagueProfiles: [{ teamsCount: 3, idPrefix: 'LG' }],
  });
  expect(teamIdsOf(tournamentRecord)).toEqual(['LG-T-0', 'LG-T-1', 'LG-T-2']);
});

it('a teamProfile teamId wins over the league idPrefix', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    leagueProfiles: [{ teamsCount: 2, idPrefix: 'LG', teamProfiles: [{ teamId: 'home' }] }],
  });
  expect(teamIdsOf(tournamentRecord)).toEqual(['home', 'LG-T-1']);
});

it('without an idPrefix the TEAM participants take generated ids', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ leagueProfiles: [{ teamsCount: 2 }] });
  const teamIds = teamIdsOf(tournamentRecord);
  expect(teamIds).toHaveLength(2);
  teamIds.forEach((teamId) => expect(teamId).not.toMatch(/-T-\d+$/));
});
