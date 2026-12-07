import { processTieFormat } from '@Assemblies/generators/mocks/processTieFormat';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { AD_HOC } from '@Constants/drawDefinitionConstants';
import { FEMALE, MALE } from '@Constants/genderConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';

const genderedSinglesTieFormat = () => ({
  winCriteria: { valueGoal: 3 },
  collectionDefinitions: [
    { collectionName: 'Male Singles', matchUpType: SINGLES, matchUpCount: 2, matchUpValue: 1, gender: MALE },
    { collectionName: 'Female Singles', matchUpType: SINGLES, matchUpCount: 2, matchUpValue: 1, gender: FEMALE },
  ],
});

describe('seeding a flight of an event with no name or category', () => {
  it('assigns the requested seeds', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      participantsProfile: { participantsCount: 0 },
    });
    tournamentEngine.setState(tournamentRecord);
    let result: any = tournamentEngine.addEvent({ event: { eventType: SINGLES } });
    expect(result.success).toEqual(true);
    const eventId = result.event.eventId;
    const updated = tournamentEngine.getTournament().tournamentRecord;

    result = mocksEngine.modifyTournamentRecord({
      eventProfiles: [{ eventId, drawProfiles: [{ drawId: 'flight', drawSize: 8, seedsCount: 2 }] }],
      tournamentRecord: updated,
    });
    expect(result.success).toEqual(true);

    tournamentEngine.setState(updated);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'flight' });
    const seedAssignments = drawDefinition.structures[0].seedAssignments.filter(({ participantId }) => participantId);
    expect(seedAssignments.length).toEqual(2);

    const participants = tournamentEngine.getParticipants().participants;
    const seeded = participants.filter((participant) =>
      participant.timeItems?.some(({ itemType }) => itemType.startsWith(`SCALE.${SEEDING}.${SINGLES}.`)),
    );
    expect(seeded.length).toEqual(2);
  });
});

describe('team size for gendered tie formats', () => {
  it('covers every gendered line of the tie', () => {
    const result: any = processTieFormat({ tieFormat: genderedSinglesTieFormat(), drawSize: 4 });
    expect(result.genders[MALE]).toEqual(2);
    expect(result.genders[FEMALE]).toEqual(2);
    expect(result.teamSize).toEqual(4);
  });

  it.each([
    ['a league', { leagueProfiles: [{ teamsCount: 4, tieFormat: genderedSinglesTieFormat() }] }],
    ['a team draw', { drawProfiles: [{ drawSize: 4, eventType: TEAM, tieFormat: genderedSinglesTieFormat() }] }],
  ])('generates teams for %s that can fill both gendered collections', (_, profile) => {
    const result: any = mocksEngine.generateTournamentRecord(profile);
    expect(result.error).toBeUndefined();
    tournamentEngine.setState(result.tournamentRecord);
    const { participants } = tournamentEngine.getParticipants({
      participantFilters: { participantTypes: [TEAM] },
      withIndividualParticipants: true,
    });
    expect(participants.length).toEqual(4);
    for (const team of participants) {
      const sexes = team.individualParticipants.map(({ person }) => person?.sex);
      expect(sexes.filter((sex) => sex === MALE).length).toBeGreaterThanOrEqual(2);
      expect(sexes.filter((sex) => sex === FEMALE).length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('scheduling profile winner finishing position range', () => {
  const startDate = '2022-01-01';
  const venueId = 'venueId';
  const schedule = (drawProfile, winnerFinishingPositionRange) =>
    mocksEngine.generateTournamentRecord({
      venueProfiles: [{ venueId, courtsCount: 4 }],
      drawProfiles: [{ drawId: 'draw', drawSize: 4, ...drawProfile }],
      schedulingProfile: [
        { scheduleDate: startDate, venues: [{ venueId, rounds: [{ drawId: 'draw', winnerFinishingPositionRange }] }] },
      ],
      startDate,
    });

  it('schedules the round whose matchUps finish in the range', () => {
    const result: any = schedule({}, '1-2');
    expect(result.error).toBeUndefined();
    expect(result.scheduledRounds.length).toEqual(1);
  });

  it('selects nothing when the range does not occur in the draw', () => {
    const result: any = schedule({}, '7-8');
    expect(result.error).toBeUndefined();
    expect(result.scheduledRounds).toEqual([]);
  });

  it('does not select matchUps that have no finishing range', () => {
    const result: any = schedule({ drawType: AD_HOC, roundsCount: 1, automated: true }, '7-8');
    expect(result.error).toBeUndefined();
    expect(result.scheduledRounds).toEqual([]);
  });

  it('schedules matchUps that have no finishing range when no range is given', () => {
    const result: any = schedule({ drawType: AD_HOC, roundsCount: 1, automated: true }, undefined);
    expect(result.error).toBeUndefined();
    expect(result.scheduledRounds.length).toEqual(1);
  });
});

describe('malformed winner finishing position ranges', () => {
  const startDate = '2022-01-01';
  const venueId = 'venueId';

  it.each([['7'], ['7-'], ['-7'], ['a-b'], ['1-x'], [7], [['1', '2']]])(
    'refuses %j',
    (winnerFinishingPositionRange) => {
      const result: any = mocksEngine.generateTournamentRecord({
        venueProfiles: [{ venueId, courtsCount: 4 }],
        drawProfiles: [{ drawId: 'draw', drawSize: 4 }],
        schedulingProfile: [
          {
            scheduleDate: startDate,
            venues: [
              {
                venueId,
                rounds: [
                  { drawId: 'draw', winnerFinishingPositionRange: '1-2' },
                  { drawId: 'draw', winnerFinishingPositionRange: winnerFinishingPositionRange as unknown as string },
                ],
              },
            ],
          },
        ],
        startDate,
      });
      expect(result.error).toEqual(INVALID_VALUES);
    },
  );
});

describe('seeds counts requested of mock draws', () => {
  const seededCount = (tournamentRecord) =>
    (tournamentRecord?.participants ?? []).filter((participant) =>
      participant.timeItems?.some(({ itemType }) => itemType.startsWith(`SCALE.${SEEDING}.`)),
    ).length;

  it.each([
    ['a draw profile', (drawProfile) => ({ drawProfiles: [drawProfile] })],
    ['a flight', (drawProfile) => ({ eventProfiles: [{ drawProfiles: [drawProfile] }] })],
  ])('%s refuses a seeds count that is not a non-negative integer', (_, profileOf) => {
    for (const seedsCount of ['x', '2', -2, 1.5]) {
      const result: any = mocksEngine.generateTournamentRecord(profileOf({ drawSize: 8, seedsCount }));
      expect(result.error).toEqual(INVALID_VALUES);
    }
  });

  it.each([
    ['a draw profile', (drawProfile) => ({ drawProfiles: [drawProfile] })],
    ['a flight', (drawProfile) => ({ eventProfiles: [{ drawProfiles: [drawProfile] }] })],
  ])('%s seeds every participant when as many seeds as participants are requested, and none for 0', (_, profileOf) => {
    let result: any = mocksEngine.generateTournamentRecord(profileOf({ drawSize: 4, seedsCount: 4 }));
    expect(result.error).toBeUndefined();
    expect(seededCount(result.tournamentRecord)).toEqual(4);

    result = mocksEngine.generateTournamentRecord(profileOf({ drawSize: 4, seedsCount: 0 }));
    expect(result.error).toBeUndefined();
    expect(seededCount(result.tournamentRecord)).toEqual(0);
  });

  it.each([
    ['a draw profile', (drawProfile) => ({ drawProfiles: [drawProfile] })],
    ['a flight', (drawProfile) => ({ eventProfiles: [{ drawProfiles: [drawProfile] }] })],
  ])('%s seeds every participant when more seeds than participants are requested', (_, profileOf) => {
    const result: any = mocksEngine.generateTournamentRecord(
      // the seeding policy's threshold (two seeds at eight) is not what is tested here: the draw's own cap is
      profileOf({ drawSize: 8, participantsCount: 4, seedsCount: 8, enforcePolicyLimits: false }),
    );
    expect(result.error).toBeUndefined();
    expect(seededCount(result.tournamentRecord)).toEqual(4);

    const drawDefinition = result.tournamentRecord.events[0].drawDefinitions[0];
    expect(drawDefinition.structures[0].seedLimit).toEqual(4);
    const seeded = drawDefinition.structures[0].seedAssignments.filter(({ participantId }) => participantId);
    expect(seeded.length).toEqual(4);
  });
});
