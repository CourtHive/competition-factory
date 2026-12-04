import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';

// A scale name that is not the event's category, so seeds can only come from the published scale names
const scaleName = 'SEEDLIST';

const setup = () => {
  const {
    eventIds: [eventId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, category: { categoryName: 'U18' } }],
  });
  tournamentEngine.setState(tournamentRecord);

  const { participants } = tournamentEngine.getParticipants({ participantFilters: { eventIds: [eventId] } });
  const scaleItemsWithParticipantIds = participants.slice(0, 4).map((participant, index) => ({
    participantId: participant.participantId,
    scaleItems: [{ scaleValue: index + 1, eventType: SINGLES_EVENT, scaleType: SEEDING, scaleName }],
  }));
  expect(tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds }).success).toEqual(true);

  return eventId;
};

const publishedSeedValues = () =>
  tournamentEngine
    .getParticipants({ usePublishState: true, withSeeding: true, withEvents: true })
    .participants.map((participant) => participant.events?.[0]?.seedValue)
    .filter(Boolean)
    .sort();

it('publishes seeding named by a list of scale names', () => {
  const eventId = setup();
  expect(publishedSeedValues()).toEqual([]);

  expect(tournamentEngine.publishEventSeeding({ eventId, seedingScaleNames: [scaleName] }).success).toEqual(true);
  expect(publishedSeedValues()).toEqual([1, 2, 3, 4]);

  expect(tournamentEngine.unPublishEventSeeding({ eventId, seedingScaleNames: [scaleName] }).success).toEqual(true);
  expect(publishedSeedValues()).toEqual([]);
});

it('publishes seeding named by a keyed map of scale names', () => {
  const eventId = setup();
  expect(tournamentEngine.publishEventSeeding({ eventId, seedingScaleNames: { MAIN: scaleName } }).success).toEqual(
    true,
  );
  expect(publishedSeedValues()).toEqual([1, 2, 3, 4]);
});

it('keeps every scale name published by successive lists', () => {
  const eventId = setup();
  tournamentEngine.publishEventSeeding({ eventId, seedingScaleNames: ['OTHER'] });
  tournamentEngine.publishEventSeeding({ eventId, seedingScaleNames: [scaleName] });

  const { publishedSeeding } = tournamentEngine.getPublishState({ eventId }).publishState.status;
  expect(Object.values(publishedSeeding.seedingScaleNames).sort()).toEqual(['OTHER', scaleName]);
  expect(publishedSeedValues()).toEqual([1, 2, 3, 4]);
});

it('reports no published scale names as an empty map', () => {
  const eventId = setup();
  tournamentEngine.publishEventSeeding({ eventId });
  const { publishedSeeding } = tournamentEngine.getPublishState({ eventId }).publishState.status;
  expect(publishedSeeding.seedingScaleNames).toEqual({});
});
