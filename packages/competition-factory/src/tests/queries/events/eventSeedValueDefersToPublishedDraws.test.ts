import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';

// Seeding published for named draws is shown where the participant appears in those draws (the draw's
// seedAssignments), not as a seed value of the event. The published view read `published.drawIds`, which a boolean
// does not have, so the event seed value was shown whichever draws the seeding was published for.

function seededEvent() {
  const {
    drawIds: [drawId],
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, seedsCount: 4 }], setState: true });
  const participantId: string = tournamentEngine
    .getEvent({ eventId })
    .event.drawDefinitions[0].structures[0].seedAssignments.find(
      (assignment: any) => assignment.participantId,
    ).participantId;
  // an event seeding the participant holds under the event's own scale name
  const result = tournamentEngine.setParticipantScaleItem({
    scaleItem: {
      eventType: SINGLES_EVENT,
      scaleDate: '2026-01-01',
      scaleType: SEEDING,
      scaleName: eventId,
      scaleValue: 7,
    },
    participantId,
  });
  expect(result.success).toEqual(true);
  return { drawId, eventId, participantId };
}

const eventEntry = (participantId: string, usePublishState: boolean) =>
  tournamentEngine.getParticipants({
    participantFilters: { participantIds: [participantId] },
    withSeeding: true,
    withEvents: true,
    withDraws: true,
    usePublishState,
  }).participants[0].events[0];

it('seeding published for the event shows the event seed value', () => {
  const { eventId, participantId } = seededEvent();
  // nothing of the event is published yet: the published view has no entry for it, and the whole view has
  expect(eventEntry(participantId, true)).toBeUndefined();
  expect(eventEntry(participantId, false).eventId).toEqual(eventId);
  expect(tournamentEngine.publishEventSeeding({ eventId }).success).toEqual(true);
  expect(eventEntry(participantId, true).seedValue).toEqual(7);
});

it('seeding published for named draws does not: the draw seed assignments carry it', () => {
  const { drawId, eventId, participantId } = seededEvent();
  expect(tournamentEngine.publishEventSeeding({ eventId, drawIds: [drawId] }).success).toEqual(true);

  const published = eventEntry(participantId, true);
  expect(published.seedValue).toBeUndefined();
  expect(published.seedAssignments.MAIN.seedValue).toEqual(1);

  // read without the publish state, everything stored is shown
  expect(eventEntry(participantId, false).seedValue).toEqual(7);
});
