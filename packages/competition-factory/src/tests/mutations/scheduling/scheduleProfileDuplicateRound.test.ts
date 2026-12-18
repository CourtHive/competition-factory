import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { EXISTING_ROUND } from '@Constants/errorConditionConstants';

function setup() {
  const startDate = '2026-06-01';
  const {
    tournamentRecord,
    drawIds: [drawId],
    venueIds: [venueId],
  } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 4 }],
    drawProfiles: [{ drawId: 'd', drawSize: 16 }],
    startDate,
    setState: true,
  });
  const { drawDefinition, event } = tournamentEngine.getEvent({ drawId });
  const round = {
    structureId: drawDefinition.structures[0].structureId,
    tournamentId: tournamentRecord.tournamentId,
    eventId: event.eventId,
    roundNumber: 1,
    drawId,
  };
  const add = (r: object) => tournamentEngine.addSchedulingProfileRound({ round: r, scheduleDate: startDate, venueId });
  return { round, add };
}

it('refuses the same round at the same venue when one copy holds an attribute set to undefined', () => {
  const { round, add } = setup();
  // an attribute present but undefined, as a caller building the round object can leave one
  expect(add({ ...round, roundSegment: undefined }).success).toEqual(true);
  expect(add(round).error).toEqual(EXISTING_ROUND);

  const { schedulingProfile } = tournamentEngine.getSchedulingProfile();
  expect(schedulingProfile[0].venues[0].rounds.length).toEqual(1);
});

it('refuses it the other way round too', () => {
  const { round, add } = setup();
  expect(add(round).success).toEqual(true);
  expect(add({ ...round, roundSegment: undefined }).error).toEqual(EXISTING_ROUND);
});

it('still accepts a different round, and another segment of the same round', () => {
  const { round, add } = setup();
  expect(add(round).success).toEqual(true);
  expect(add({ ...round, roundNumber: 2 }).success).toEqual(true);

  const segmented = { ...round, roundNumber: 3 };
  expect(add({ ...segmented, roundSegment: { segmentNumber: 1, segmentsCount: 2 } }).success).toEqual(true);
  expect(add({ ...segmented, roundSegment: { segmentNumber: 2, segmentsCount: 2 } }).success).toEqual(true);
  expect(add({ ...segmented, roundSegment: { segmentNumber: 2, segmentsCount: 2 } }).error).toEqual(EXISTING_ROUND);
});
