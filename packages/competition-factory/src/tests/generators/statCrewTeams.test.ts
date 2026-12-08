import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants and types
import { TEAM_EVENT } from '@Constants/eventConstants';
import { TEAM } from '@Constants/participantConstants';
import type { Tournament } from '@Types/tournamentTypes';

type StatCrewTeam = { id: string; name: string; childArray: unknown[] };
const teamsOf = (game: { childArray: { team?: StatCrewTeam }[] }) =>
  game.childArray.flatMap(({ team }) => (team ? [team] : []));

function completedDual(): Tournament {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ eventType: TEAM_EVENT, drawSize: 2 }],
    completeAllMatchUps: true,
  });
  return tournamentRecord;
}

describe('generateStatCrew teams', () => {
  it('reports a dual for the two teams that played it, not a record team that did not', () => {
    const tournamentRecord = completedDual();
    tournamentRecord.participants?.push({
      participantName: 'Did Not Play',
      individualParticipantIds: [],
      participantType: TEAM,
      participantId: 'bystander',
    });
    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.generateStatCrew();
    expect(result.success).toEqual(true);
    const [game] = result.json;
    const teamIds = teamsOf(game).map(({ id }) => id);
    expect(teamIds).toHaveLength(2);
    expect(teamIds).not.toContain('bystander');
  });

  it('reports a team that enumerates no individuals, with no players', () => {
    const tournamentRecord = completedDual();
    const team = tournamentRecord.participants?.find(({ participantType }) => participantType === TEAM);
    if (!team) throw new Error('the dual has teams');
    delete team.individualParticipantIds;
    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.generateStatCrew();
    expect(result.success).toEqual(true);
    const reported = teamsOf(result.json[0]).find(({ id }) => id === team.participantId);
    expect(reported?.childArray).toEqual([]);
  });
});
