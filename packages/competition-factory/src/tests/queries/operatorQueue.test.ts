import { operatorPlacementOptions } from '@Query/matchUp/operatorPlacement';
import { mocksEngine } from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

const date = '2030-01-03';
function setup() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 804,
    startDate: date,
    endDate: '2030-01-05',
    drawProfiles: [{ drawSize: 8 }],
    venueProfiles: [{ courtsCount: 2 }],
  });
  tournamentRecord.localTimeZone = 'America/New_York';
  const venue = defined(tournamentRecord.venues?.[0]);
  const [a, b] = defined(venue.courts);
  for (const court of defined(venue.courts)) court.dateAvailability = [{ date, startTime: '08:00', endTime: '18:00' }];
  const event = defined(tournamentRecord.events?.[0]);
  const draw = defined(event.drawDefinitions?.[0]);
  const structure = defined(draw.structures?.[0]);
  if (!('matchUps' in structure)) throw Error('Expected first round');
  const [match, other] = defined(structure.matchUps).filter((row) => row.roundNumber === 1);
  const target = {
    tournamentId: tournamentRecord.tournamentId,
    eventId: event.eventId,
    drawId: draw.drawId,
    matchUpId: match.matchUpId,
  };
  match.schedule = { scheduledDate: date, scheduledTime: '11:00' };
  const dateNow = Date.parse('2030-01-03T14:00:00Z');
  const read = () => operatorPlacementOptions({ tournamentRecord, target, now: dateNow, reviewAssignment: true });
  const first = {
    scheduledDate: date,
    scheduledTime: '11:00',
    venueId: venue.venueId,
    courtId: a.courtId,
    courtOrder: 1,
  };
  match.schedule = first;
  other.schedule = { ...first, scheduledTime: '14:00', courtOrder: 2 };
  return { read, match, other, a, b, venue, tournamentRecord, target, dateNow };
}
describe('reviewed operator queue', () => {
  it('offers a different court and a reversible adjacent exchange without touching the source', () => {
    const { read, match, other, a, b, tournamentRecord } = setup();
    const before = JSON.stringify(tournamentRecord);
    const result = read();
    expect(result).toMatchObject({
      current: { courtId: a.courtId, courtOrder: 1 },
      choices: [{ courtId: b.courtId, courtOrder: 1 }],
      exchanges: [{ target: { matchUpId: other.matchUpId }, courtOrder: 2 }],
    });
    expect(result.current?.scheduledTime).toBe(match.schedule?.scheduledTime);
    expect(JSON.stringify(tournamentRecord)).toBe(before);
  });
  it('withholds occupied and booked choices and rejects ambiguous, called, past or shared assignments', () => {
    const { read, match, other, venue, b, tournamentRecord, target, dateNow } = setup();
    b.dateAvailability = [
      { date, startTime: '08:00', endTime: '18:00', bookings: [{ startTime: '10:00', endTime: '12:00' }] },
    ];
    expect(read().choices).toEqual([]);
    defined(other.schedule).scheduledTime = '11:05';
    expect(read().exchanges).toEqual([]);
    defined(other.schedule).courtOrder = 1;
    expect(read().current).toBeUndefined();
    defined(other.schedule).courtOrder = 2;
    expect(
      operatorPlacementOptions({ tournamentRecord, target, now: dateNow + 3 * 3600000, reviewAssignment: true })
        .current,
    ).toBeUndefined();
    defined(match.schedule).calledAt = '2030-01-03T15:58:00.000Z';
    expect(read().current).toBeUndefined();
    delete defined(match.schedule).calledAt;
    venue.facilityId = 'linked';
    expect(read().current).toBeUndefined();
  });
});
