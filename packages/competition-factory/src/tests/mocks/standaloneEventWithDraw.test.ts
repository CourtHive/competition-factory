import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

// The mocks governor documents generateEventWithDraw without a tournamentRecord. A SINGLES or DOUBLES call succeeded;
// a TEAM call wrote its teams to the absent record and was refused with "Missing tournamentRecord".
describe('generateEventWithDraw without a tournamentRecord', () => {
  it.each([SINGLES, DOUBLES, TEAM])('%s', (eventType) => {
    const result: any = mocksEngine.generateEventWithDraw({ drawProfile: { drawSize: 4, eventType } });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    expect(result.event.eventType).toEqual(eventType);
    expect(result.drawDefinition.drawId).toEqual(result.drawId);
    expect(result.event.entries.length).toEqual(4);
  });

  it('returns the TEAM participants it generated', () => {
    const result: any = mocksEngine.generateEventWithDraw({ drawProfile: { drawSize: 4, eventType: TEAM } });
    const teams = result.targetParticipants ?? [];
    expect(teams.length).toEqual(4);
    expect(teams.every((team) => team.participantType === TEAM)).toEqual(true);
    const entryIds = new Set(result.event.entries.map((entry) => entry.participantId));
    expect(teams.every((team) => entryIds.has(team.participantId))).toEqual(true);
    expect(teams.every((team) => team.individualParticipantIds.length > 0)).toEqual(true);
  });
});

// A record generated with no participants holds no participants array, and modifying it counted that absent array.
it('modifyTournamentRecord counts no participants on a record that has none', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 0 } });
  expect(tournamentRecord.participants?.length ?? 0).toEqual(0);

  const result: any = mocksEngine.modifyTournamentRecord({
    participantsProfile: { participantsCount: 0 },
    tournamentRecord,
  });
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);
  expect(result.totalParticipantsCount).toEqual(0);
});
