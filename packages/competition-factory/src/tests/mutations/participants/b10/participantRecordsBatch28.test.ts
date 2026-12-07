import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INDIVIDUAL, PAIR, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { RATING } from '@Constants/scaleConstants';
import {
  DUPLICATE_VALUE,
  INVALID_PARTICIPANT_IDS,
  INVALID_VALUES,
  NO_PARTICIPANT_REMOVED,
  PARTICIPANT_NOT_FOUND,
} from '@Constants/errorConditionConstants';

function individualsTournament(participantsCount = 6) {
  const result: any = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount },
    setState: true,
  });
  expect(result.success).toEqual(true);
  return tournamentEngine
    .getParticipants({ participantFilters: { participantTypes: [INDIVIDUAL] } })
    .participants.map((participant: any) => participant.participantId);
}

function rewriteRecord(change: (tournamentRecord: any) => void) {
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
  change(tournamentRecord);
  const result: any = tournamentEngine.setState(tournamentRecord);
  expect(result.success).toEqual(true);
}

function addTeams(names: string[], rosters: string[][] = []) {
  const participants = names.map((participantName, i) => ({
    individualParticipantIds: rosters[i] ?? [],
    participantType: TEAM_PARTICIPANT,
    participantRole: COMPETITOR,
    participantName,
  }));
  const result: any = tournamentEngine.addParticipants({ participants, returnParticipants: true });
  expect(result.success).toEqual(true);
  return result.participants.map((participant: any) => participant.participantId);
}

const rosterOf = (participantId: string) =>
  tournamentEngine.findParticipant({ participantId }).participant.individualParticipantIds;
const allParticipants = () => tournamentEngine.getTournament().tournamentRecord.participants;

describe('scaledTeamAssignment', () => {
  it('refuses a blank entrant ID before clearing the existing rosters', () => {
    const ids = individualsTournament(6);
    const teamIds = addTeams(['A', 'B'], [[ids[0]], [ids[1]]]);

    const result: any = tournamentEngine.scaledTeamAssignment({
      scaledParticipants: [
        { participantId: ids[2], scaleValue: 1 },
        { participantId: '', scaleValue: 2 },
      ],
      teamParticipantIds: teamIds,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(rosterOf(teamIds[0])).toEqual([ids[0]]);
    expect(rosterOf(teamIds[1])).toEqual([ids[1]]);
  });

  it('refuses before adding teams to reach teamsCount', () => {
    const ids = individualsTournament(4);
    const before = allParticipants().length;
    const result: any = tournamentEngine.scaledTeamAssignment({
      scaledParticipants: [
        { participantId: ids[0], scaleValue: 1 },
        { participantId: '', scaleValue: 2 },
      ],
      teamsCount: 2,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(allParticipants().length).toEqual(before);
  });

  it('refuses an entrant ID that is not a participant in the tournament', () => {
    const ids = individualsTournament(4);
    const teamIds = addTeams(['A', 'B'], [[ids[0]], []]);
    const result: any = tournamentEngine.scaledTeamAssignment({
      scaledParticipants: [
        { participantId: ids[1], scaleValue: 1 },
        { participantId: 'not-a-participant', scaleValue: 2 },
      ],
      teamParticipantIds: teamIds,
    });
    expect(result.error).toEqual(PARTICIPANT_NOT_FOUND);
    expect(rosterOf(teamIds[0])).toEqual([ids[0]]);
    expect(rosterOf(teamIds[1])).toEqual([]);
  });

  it('reads an object-valued rating through the accessor once', () => {
    const ids = individualsTournament(4);
    const teamIds = addTeams(['A', 'B']);
    const scaleAttributes = { scaleType: RATING, eventType: SINGLES_EVENT, scaleName: 'WTN', accessor: 'wtnRating' };
    const ratings = [12.5, 3, 7.25, 20];
    let result: any = tournamentEngine.setParticipantScaleItems({
      scaleItemsWithParticipantIds: ids.map((participantId: string, i: number) => ({
        scaleItems: [{ ...scaleAttributes, scaleValue: { wtnRating: ratings[i], confidence: 50 } }],
        participantId,
      })),
    });
    expect(result.success).toEqual(true);

    result = tournamentEngine.scaledTeamAssignment({
      individualParticipantIds: ids,
      teamParticipantIds: teamIds,
      scaleAttributes,
    });
    expect(result.success).toEqual(true);
    expect(result.scaledParticipants.map(({ scaleValue }: any) => scaleValue)).toEqual([3, 7.25, 12.5, 20]);
    // snake order: A takes the lowest, B the next two, A the highest
    expect(rosterOf(teamIds[0])).toEqual([ids[1], ids[3]]);
    expect(rosterOf(teamIds[1])).toEqual([ids[2], ids[0]]);
  });

  it('follows the requested team order, not the record order', () => {
    const ids = individualsTournament(3);
    const [a, b, c] = addTeams(['A', 'B', 'C']);
    const scaledParticipants = ids.map((participantId: string, i: number) => ({ participantId, scaleValue: i + 1 }));

    let result: any = tournamentEngine.scaledTeamAssignment({ teamParticipantIds: [c, a, b], scaledParticipants });
    expect(result.success).toEqual(true);
    expect([rosterOf(c), rosterOf(a), rosterOf(b)]).toEqual([[ids[0]], [ids[1]], [ids[2]]]);

    result = tournamentEngine.scaledTeamAssignment({
      teamParticipantIds: [a, b, c],
      initialTeamIndex: 1,
      scaledParticipants,
    });
    expect(result.success).toEqual(true);
    expect([rosterOf(b), rosterOf(c), rosterOf(a)]).toEqual([[ids[0]], [ids[1]], [ids[2]]]);
  });

  it('ranks a zero rating first in ascending order', () => {
    const ids = individualsTournament(3);
    const teamIds = addTeams(['A', 'B', 'C']);
    const result: any = tournamentEngine.scaledTeamAssignment({
      scaledParticipants: [
        { participantId: ids[0], scaleValue: 2 },
        { participantId: ids[1], scaleValue: 0 },
        { participantId: ids[2], scaleValue: 1 },
      ],
      teamParticipantIds: teamIds,
    });
    expect(result.success).toEqual(true);
    expect(result.scaledParticipants.map(({ scaleValue }: any) => scaleValue)).toEqual([0, 1, 2]);
    expect(rosterOf(teamIds[0])).toEqual([ids[1]]);
  });

  it('preserves memberships when a stored team has no individual ID list', () => {
    const ids = individualsTournament(2);
    const teamIds = addTeams(['A']);
    rewriteRecord((tournamentRecord) => {
      const team = tournamentRecord.participants.find((p: any) => p.participantId === teamIds[0]);
      delete team.individualParticipantIds;
    });
    const result: any = tournamentEngine.scaledTeamAssignment({
      scaledParticipants: [{ participantId: ids[0], scaleValue: 1 }],
      clearExistingAssignments: false,
      teamParticipantIds: teamIds,
    });
    expect(result.success).toEqual(true);
    expect(rosterOf(teamIds[0])).toEqual([ids[0]]);
  });
});

describe('addPersons', () => {
  it('refuses two people with the same new person ID', () => {
    tournamentEngine.newTournamentRecord();
    const person = { standardFamilyName: 'Same', standardGivenName: 'Person', personId: 'dup-person' };
    const result: any = tournamentEngine.addPersons({ persons: [person, { ...person }] });
    expect(result.error).toEqual(DUPLICATE_VALUE);
    expect(allParticipants() ?? []).toEqual([]);
  });

  it('refuses a person paired with themselves before adding anyone', () => {
    tournamentEngine.newTournamentRecord();
    const result: any = tournamentEngine.addPersons({
      persons: [
        {
          standardFamilyName: 'Solo',
          standardGivenName: 'Player',
          personId: 'p1',
          pairedPersons: [{ personId: 'p1' }],
        },
      ],
    });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(allParticipants() ?? []).toEqual([]);
  });
});

describe('pair participants', () => {
  it('refuses a pair that names the same individual twice', () => {
    const ids = individualsTournament(2);
    const before = allParticipants().length;
    const result: any = tournamentEngine.addParticipant({
      participant: { participantType: PAIR, participantRole: COMPETITOR, individualParticipantIds: [ids[0], ids[0]] },
    });
    expect(result.error).toEqual(INVALID_PARTICIPANT_IDS);
    expect(allParticipants().length).toEqual(before);
  });

  it('lists a stored pair of one person once, with no partner under "undefined"', () => {
    const ids = individualsTournament(2);
    rewriteRecord((tournamentRecord) => {
      tournamentRecord.participants.push({
        individualParticipantIds: [ids[0], ids[0]],
        participantRole: COMPETITOR,
        participantId: 'one-person-pair',
        participantType: PAIR,
      });
    });
    const { participantMap }: any = tournamentEngine.getParticipants();
    expect(participantMap[ids[0]].participant.pairParticipantIds).toEqual(['one-person-pair']);
    expect(Object.keys(participantMap[ids[0]].pairIdMap)).not.toContain('undefined');
  });

  it('omits the participant of an existing pair when returnParticipant is false', () => {
    const ids = individualsTournament(2);
    const participant = {
      participantType: PAIR,
      participantRole: COMPETITOR,
      individualParticipantIds: [ids[0], ids[1]],
    };
    let result: any = tournamentEngine.addParticipant({ participant: { ...participant } });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addParticipant({ participant: { ...participant }, returnParticipant: false });
    expect(result.success).toEqual(true);
    expect(result.existingParticipant).toEqual(true);
    expect(result.participant).toBeUndefined();
  });
});

describe('createTeamsFromParticipantAttributes', () => {
  it('groups numeric values, zero included, into one team per value', () => {
    const ids = individualsTournament(4);
    rewriteRecord((tournamentRecord) => {
      const scores = [0, 0, 5, 5];
      tournamentRecord.participants.forEach((p: any) => {
        const index = ids.indexOf(p.participantId);
        if (index >= 0) p.person.squad = scores[index];
      });
    });
    const result: any = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'squad' });
    expect(result.success).toEqual(true);
    const teams = allParticipants().filter((p: any) => p.participantType === TEAM_PARTICIPANT);
    expect(teams.map((team: any) => [team.participantName, team.individualParticipantIds])).toEqual([
      ['0', [ids[0], ids[1]]],
      ['5', [ids[2], ids[3]]],
    ]);
  });

  it('does not add another team for a country that already has one', () => {
    individualsTournament(8);
    let result: any = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).toEqual(true);
    const teamCount = () => allParticipants().filter((p: any) => p.participantType === TEAM_PARTICIPANT).length;
    const firstCount = teamCount();
    expect(firstCount).toBeGreaterThan(0);

    result = tournamentEngine.createTeamsFromParticipantAttributes({ personAttribute: 'nationalityCode' });
    expect(result.success).not.toEqual(true);
    expect(teamCount()).toEqual(firstCount);
  });
});

describe('removeParticipantIdsFromAllTeams', () => {
  it('refuses when the participant belongs to none of the teams', () => {
    const ids = individualsTournament(3);
    addTeams(['A'], [[ids[0]]]);
    const result: any = tournamentEngine.removeParticipantIdsFromAllTeams({ individualParticipantIds: [ids[2]] });
    expect(result.error).toEqual(NO_PARTICIPANT_REMOVED);
  });
});

describe('participant map construction', () => {
  it('ignores member IDs on an INDIVIDUAL or untyped participant', () => {
    const ids = individualsTournament(3);
    rewriteRecord((tournamentRecord) => {
      const [first, second] = tournamentRecord.participants.filter((p: any) => ids.includes(p.participantId));
      first.individualParticipantIds = [ids[2]];
      tournamentRecord.participants.push({ participantId: 'untyped', individualParticipantIds: [ids[2]] });
      expect(second).toBeDefined();
    });
    const result: any = tournamentEngine.getParticipants({});
    expect(result.participants.length).toBeGreaterThan(0);
    expect(result.participantMap[ids[2]].participant.teamParticipantIds).toEqual([]);
  });

  it('does not throw on a truthy non-boolean positionedParticipants filter', () => {
    individualsTournament(3);
    const result: any = tournamentEngine.getParticipants({
      participantFilters: { positionedParticipants: 'yes' as any },
    });
    expect(result.participants).toEqual([]);
  });
});
