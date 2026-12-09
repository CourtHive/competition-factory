import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { RATING } from '@Constants/scaleConstants';
import { WTN } from '@Constants/ratingConstants';

const scaleAttributes = { scaleType: RATING, eventType: SINGLES_EVENT, scaleName: WTN };

// four rated participants and four whose WTN value holds only a confidence: the confidence is not a rating
function setUp() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 8 },
    setState: true,
  });
  const participantIds = (tournamentRecord.participants ?? []).map(({ participantId }) => participantId);
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'rated', eventType: SINGLES_EVENT } });
  tournamentEngine.addEventEntries({ eventId: event.eventId, participantIds });
  const scaleValues = [
    { wtnRating: 10, confidence: 90 },
    { wtnRating: 12, confidence: 90 },
    { wtnRating: 14, confidence: 90 },
    { wtnRating: 16, confidence: 90 },
    { confidence: 11 },
    { confidence: 13 },
    { confidence: 15 },
    { confidence: 80 },
  ];
  const result: any = tournamentEngine.setParticipantScaleItems({
    scaleItemsWithParticipantIds: scaleValues.map((scaleValue, index) => ({
      participantId: participantIds[index],
      scaleItems: [{ ...scaleAttributes, scaleValue }],
    })),
  });
  expect(result.success).toEqual(true);
  return { eventId: event.eventId, ratedIds: participantIds.slice(0, 4) };
}

it('scaled entries include only values with a number at the accessor', () => {
  const { eventId, ratedIds } = setUp();
  const { scaledEntries } = tournamentEngine.getScaledEntries({ eventId, scaleAttributes });
  expect(scaledEntries.map(({ participantId }) => participantId)).toEqual(ratedIds);
});

it('a flight scale range admits only values with a number at the accessor', () => {
  const { eventId, ratedIds } = setUp();
  const result: any = tournamentEngine.generateFlightProfile({
    scaleRange: { min: 1, max: 40 },
    scaleAttributes,
    flightsCount: 1,
    eventId,
  });
  expect(result.success).toEqual(true);
  const flightIds = result.flightProfile.flights[0].drawEntries.map(({ participantId }) => participantId);
  expect(flightIds.sort()).toEqual([...ratedIds].sort());
});
