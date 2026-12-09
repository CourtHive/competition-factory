import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_EMBARGO } from '@Constants/errorConditionConstants';

/**
 * One embargo rule across every publish method. An empty-string embargo was ignored by `publishEvent`,
 * `publishOrderOfPlay` and `publishParticipants` — publishing IMMEDIATELY what the caller asked to withhold — while
 * `publishTournamentInfo` refused it. Every method now refuses it, and refuses before anything is written.
 */

function seed() {
  const {
    eventIds: [eventId],
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
  const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
  return { eventId, drawId, structureId };
}

const snapshot = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

function expectRefusedUnwritten(publish: () => any) {
  const before = snapshot();
  const result = publish();
  expect(result.error).toEqual(INVALID_EMBARGO);
  expect(result.context).toEqual({ embargo: '' });
  expect(snapshot()).toEqual(before);
}

describe('an empty-string embargo is refused by every publish method, with nothing written', () => {
  it('publishTournamentInfo', () => {
    seed();
    expectRefusedUnwritten(() => tournamentEngine.publishTournamentInfo({ embargo: '' }));
  });

  it('publishOrderOfPlay', () => {
    seed();
    expectRefusedUnwritten(() => tournamentEngine.publishOrderOfPlay({ embargo: '' }));
  });

  it('publishParticipants', () => {
    seed();
    expectRefusedUnwritten(() => tournamentEngine.publishParticipants({ embargo: '' }));
  });

  const EVENT_DETAILS: [string, (drawId: string, structureId: string) => any][] = [
    ['publishingDetail', (drawId) => ({ [drawId]: { publishingDetail: { published: true, embargo: '' } } })],
    ['stageDetails', (drawId) => ({ [drawId]: { stageDetails: { MAIN: { published: true, embargo: '' } } } })],
    [
      'structureDetails',
      (drawId, structureId) => ({
        [drawId]: { structureDetails: { [structureId]: { published: true, embargo: '' } } },
      }),
    ],
    [
      'scheduledRounds',
      (drawId, structureId) => ({
        [drawId]: {
          structureDetails: {
            [structureId]: { published: true, scheduledRounds: { 1: { published: true, embargo: '' } } },
          },
        },
      }),
    ],
  ];

  it.each(EVENT_DETAILS)('publishEvent — %s', (_, buildDrawDetails) => {
    const { eventId, drawId, structureId } = seed();
    const drawDetails = buildDrawDetails(drawId, structureId);
    expectRefusedUnwritten(() => tournamentEngine.publishEvent({ eventId, drawDetails }));
  });

  it('still treats an absent embargo as none', () => {
    const { eventId } = seed();
    expect(tournamentEngine.publishTournamentInfo({}).success).toEqual(true);
    expect(tournamentEngine.publishOrderOfPlay({}).success).toEqual(true);
    expect(tournamentEngine.publishParticipants({}).success).toEqual(true);
    expect(tournamentEngine.publishEvent({ eventId }).success).toEqual(true);
  });
});

describe('publishOrderOfPlay names the embargo it refuses', () => {
  it('returns the refused top-level embargo as context', () => {
    seed();
    const embargo = '2099-06-20T12:00:00';
    const result: any = tournamentEngine.publishOrderOfPlay({ embargo });
    expect(result.error).toEqual(INVALID_EMBARGO);
    expect(result.context).toEqual({ embargo });
  });
});
