/**
 * An individual's team memberships carry the team's online resources, so a side showing the individual can show
 * the team they play for (a logo, typically). Each membership holds its own copies, and the default privacy policy
 * still strips them.
 */

import { addParticipantGroupings } from '@Query/drawDefinition/avoidance/addParticipantGroupings';
import POLICY_PRIVACY_DEFAULT from '@Fixtures/policies/POLICY_PRIVACY_DEFAULT';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { GROUP, INDIVIDUAL, TEAM } from '@Constants/participantConstants';

const LOGO = { name: 'logo', resourceType: 'URL', resourceSubType: 'IMAGE', identifier: 'https://example.com/a.png' };

// a TEAM event's teams, the first given a logo, and a SINGLES draw of the first team's members
function setup() {
  mocksEngine.generateTournamentRecord({ setState: true, drawProfiles: [{ drawSize: 4, eventType: TEAM }] });
  const teams = tournamentEngine.getParticipants({ participantFilters: { participantTypes: [TEAM] } }).participants;
  const [team, other] = teams;
  let result: any = tournamentEngine.modifyParticipant({
    participant: { participantId: team.participantId, onlineResources: [LOGO] },
  });
  expect(result.success).toBe(true);

  result = tournamentEngine.addEvent({ event: { eventName: 'Singles', eventType: 'SINGLES' } });
  const { eventId } = result.event;
  const participantIds = [...team.individualParticipantIds.slice(0, 2), ...other.individualParticipantIds.slice(0, 2)];
  result = tournamentEngine.addEventEntries({ eventId, participantIds });
  expect(result.success).toBe(true);
  const { drawDefinition } = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 4 });
  result = tournamentEngine.addDrawDefinition({ eventId, drawDefinition });
  expect(result.success).toBe(true);

  const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { eventIds: [eventId] } });
  const participants = matchUps.flatMap((matchUp: any) => matchUp.sides.map((side: any) => side.participant));
  return { team, other, participants: participants.filter(Boolean) };
}

describe('team memberships carry the team online resources', () => {
  it('a matchUp side shows the logo of the team its individual plays for', () => {
    const { team, other, participants } = setup();
    expect(participants).toHaveLength(4);
    const members = participants.filter((p: any) => team.individualParticipantIds.includes(p.participantId));
    const others = participants.filter((p: any) => other.individualParticipantIds.includes(p.participantId));
    expect(members).toHaveLength(2);
    expect(others).toHaveLength(2);

    for (const member of members) {
      expect(member.teams).toHaveLength(1);
      expect(member.teams[0].participantId).toEqual(team.participantId);
      expect(member.teams[0].onlineResources).toEqual([LOGO]);
    }
    // a team with no online resources adds no key
    for (const member of others) {
      expect(member.teams).toHaveLength(1);
      expect(member.teams[0].participantId).toEqual(other.participantId);
      expect(Object.keys(member.teams[0])).not.toContain('onlineResources');
    }
  });

  it('getParticipants withGroupings carries them, and every membership holds its own copies', () => {
    const { team } = setup();
    const { participants } = tournamentEngine.getParticipants({
      participantFilters: { participantIds: team.individualParticipantIds.slice(0, 2) },
      withGroupings: true,
    });
    expect(participants).toHaveLength(2);
    const [first, second] = participants;
    expect(first.teams[0].onlineResources).toEqual([LOGO]);
    expect(second.teams[0].onlineResources).toEqual([LOGO]);

    first.teams[0].onlineResources[0].identifier = 'changed';
    expect(second.teams[0].onlineResources[0].identifier).toEqual(LOGO.identifier);
    const stored = tournamentEngine.getParticipants({ participantFilters: { participantIds: [team.participantId] } })
      .participants[0];
    expect(stored.onlineResources[0].identifier).toEqual(LOGO.identifier);
  });

  it('the default privacy policy still strips them', () => {
    const { team } = setup();
    const { participants } = tournamentEngine.getParticipants({
      participantFilters: { participantIds: team.individualParticipantIds.slice(0, 2) },
      policyDefinitions: POLICY_PRIVACY_DEFAULT,
      withGroupings: true,
    });
    expect(participants).toHaveLength(2);
    for (const participant of participants) {
      expect(participant.teams[0].participantName).toEqual(team.participantName);
      expect(participant.teams[0].onlineResources).toBeUndefined();
    }
  });

  it('draw avoidance groupings carry them for teams and groups', () => {
    const individual = { participantId: 'i1', participantType: INDIVIDUAL };
    const teamParticipant = {
      participantId: 't1',
      participantType: TEAM,
      individualParticipantIds: ['i1'],
      onlineResources: [LOGO],
    };
    const group = {
      participantId: 'g1',
      participantType: GROUP,
      individualParticipantIds: ['i1'],
      onlineResources: [{ ...LOGO, identifier: 'https://example.com/g.png' }],
    };
    const { participantsWithGroupings } = addParticipantGroupings({
      participants: [individual, teamParticipant, group] as any,
    });
    const hydrated: any = participantsWithGroupings.find((p) => p.participantId === 'i1');
    expect(hydrated.teams[0].onlineResources).toEqual([LOGO]);
    expect(hydrated.groups[0].onlineResources[0].identifier).toEqual('https://example.com/g.png');
    expect(hydrated.teams[0].onlineResources[0]).not.toBe(
      participantsWithGroupings.find((p) => p.participantId === 't1')!.onlineResources![0],
    );
  });
});
