import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { INSUFFICIENT_UUIDS } from '@Constants/errorConditionConstants';

function eventWithEntries() {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount: 16 } }],
    setState: true,
  });
  return eventId;
}

const drawIdsOf = (result: any) => result.flightProfile.flights.map(({ drawId }: { drawId: string }) => drawId);

it('takes every drawId from a supplied pool, without consuming the caller list', () => {
  const eventId = eventWithEntries();
  const uuids = ['f-1', 'f-2', 'f-3'];
  const result = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 3, uuids });
  expect(result.success).toEqual(true);
  expect(drawIdsOf(result)).toEqual(['f-3', 'f-2', 'f-1']);
  expect(uuids).toEqual(['f-1', 'f-2', 'f-3']);
});

it('refuses a supplied pool that is shorter than the flights it must name, rather than minting the rest', () => {
  const eventId = eventWithEntries();
  let result: any = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 3, uuids: ['f-1'] });
  expect(result.error).toEqual(INSUFFICIENT_UUIDS);
  expect(result.flightProfile).toBeUndefined();

  // an empty pool is a supplied pool
  result = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 2, uuids: [] });
  expect(result.error).toEqual(INSUFFICIENT_UUIDS);

  // nothing was attached
  expect(tournamentEngine.getFlightProfile({ eventId }).flightProfile).toBeUndefined();
});

it('mints every drawId when no pool is supplied', () => {
  const eventId = eventWithEntries();
  const result = tournamentEngine.generateFlightProfile({ eventId, flightsCount: 3 });
  expect(result.success).toEqual(true);
  const drawIds = drawIdsOf(result);
  expect(new Set(drawIds).size).toEqual(3);
  drawIds.forEach((drawId: string) => expect(typeof drawId).toEqual('string'));
});
