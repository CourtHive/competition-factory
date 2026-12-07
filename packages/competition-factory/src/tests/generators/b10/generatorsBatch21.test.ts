import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import fs from 'fs-extra';

// constants
import { INDIVIDUAL, TEAM } from '@Constants/participantConstants';
import { SINGLES } from '@Constants/matchUpTypes';

const individualsOf = (tournamentRecord: any) =>
  tournamentRecord.participants.filter(({ participantType }) => participantType === INDIVIDUAL);

describe('anonymizeTournamentRecord', () => {
  it('replaces persons recorded with the short sex codes F, M and O', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 6 },
    });
    const codes = ['F', 'M', 'O', 'F', 'M', 'O'];
    individualsOf(tournamentRecord).forEach((participant, index) => {
      participant.person.sex = codes[index];
    });

    const result: any = mocksEngine.anonymizeTournamentRecord({ tournamentRecord });
    expect(result.success).toEqual(true);
    const persons = individualsOf(result.tournamentRecord).map(({ person }) => person);
    expect(persons).toHaveLength(6);
    expect(persons.map(({ sex }) => sex)).toEqual(['FEMALE', 'MALE', 'OTHER', 'FEMALE', 'MALE', 'OTHER']);
    for (const person of persons) expect(person.personId).toBeDefined();
  });

  it('completes a partial replacement organisation with the identifiers a tournament requires', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 4 },
    });
    tournamentRecord.parentOrganisation = {
      organisationAbbreviation: 'RPL',
      organisationName: 'Real Provider Ltd',
      organisationId: 'real-provider',
    };
    const parentOrganisation = { organisationName: 'Mock Provider' };

    const result: any = mocksEngine.anonymizeTournamentRecord({ tournamentRecord, parentOrganisation });
    expect(result.success).toEqual(true);
    const organisation = result.tournamentRecord.parentOrganisation;
    expect(organisation.organisationName).toEqual('Mock Provider');
    expect(typeof organisation.organisationId).toEqual('string');
    expect(organisation.organisationId).not.toEqual('real-provider');
    expect(organisation.organisationAbbreviation).toEqual('MP');
    // the caller's organisation is not changed
    expect(parentOrganisation).toEqual({ organisationName: 'Mock Provider' });
  });
});

describe('generateStatCrew', () => {
  it('exports a match whose player has left the team roster', () => {
    const tournamentRecord = JSON.parse(fs.readFileSync('./src/tests/generators/dual.codes.json', 'utf-8'));
    tournamentEngine.setState(tournamentRecord);
    const singles: any = tournamentEngine
      .allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [SINGLES] } })
      .matchUps.find(({ sides }) => sides?.every(({ participantId }) => participantId));
    const leaver = singles.sides[0].participant;
    const teamId = leaver.teams?.[0]?.participantId;
    expect(teamId).toBeDefined();

    const { tournamentRecord: stored }: any = tournamentEngine.getTournament();
    const team = stored.participants.find(({ participantId }) => participantId === teamId);
    expect(team.participantType).toEqual(TEAM);
    team.individualParticipantIds = team.individualParticipantIds.filter((id) => id !== leaver.participantId);
    tournamentEngine.setState(stored);

    const result: any = tournamentEngine.generateStatCrew({});
    expect(result.success).toEqual(true);
    const scores = result.json[0].singles_matches.flatMap(({ singles_match }) =>
      singles_match.childArray.map(({ singles_score }) => singles_score),
    );
    const leaverScore = scores.find(({ name }) => name === leaver.participantName);
    expect(leaverScore).toBeDefined();
    // the player is reported for the team they played for in this match, without a roster uniform number
    expect(leaverScore.uni).toBeUndefined();
    const sameSide = scores.find(
      ({ name, vh }) => name !== leaver.participantName && vh === leaverScore.vh && vh !== undefined,
    );
    expect(sameSide?.team).toEqual(leaverScore.team);
  });
});
