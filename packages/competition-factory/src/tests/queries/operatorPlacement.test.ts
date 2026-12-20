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
    drawProfiles: [{ drawSize: 4 }],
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
  const read = (proposedTime?: string, now = Date.parse('2030-01-03T15:30:00Z')) =>
    operatorPlacementOptions({ tournamentRecord, target, now, proposedTime });
  return { read, tournamentRecord, match, other, a, b, venue };
}

describe('first placement options', () => {
  it('uses a tournament-local clock, offers only open courts and leaves the input intact', () => {
    const { read, tournamentRecord, a, b, match } = setup();
    const before = structuredClone(tournamentRecord);
    expect(read()).toMatchObject({
      scheduledDate: date,
      scheduledTime: '11:00',
      choices: [
        { courtId: a.courtId, courtOrder: 1 },
        { courtId: b.courtId, courtOrder: 1 },
      ],
    });
    expect(tournamentRecord).toEqual(before);
    expect(read('14:00').scheduledTime).toBe('11:00');
    expect(read(undefined, Date.parse('2030-01-03T16:00:00Z')).choices).toEqual([]);
    delete defined(match.schedule).scheduledTime;
    expect(read().reason).toBe('time');
    expect(read('11:30').choices).toHaveLength(2);
  });
  it('honors venue hours, disabled courts, timed bookings and grid reservations', () => {
    const { read, a, b, venue } = setup();
    a.disabled = { dates: [date] };
    expect(read().choices.map((choice) => choice.courtId)).toEqual([b.courtId]);
    defined(b.dateAvailability?.[0]).bookings = [{ startTime: '11:20', endTime: '12:00' }];
    expect(read().choices).toEqual([]);
    defined(b.dateAvailability?.[0]).bookings = [{ courtOrder: 1 }];
    expect(read().choices).toEqual([]);
    defined(b.dateAvailability?.[0]).bookings = [];
    venue.dateAvailability = [{ date, startTime: '08:00', endTime: '11:05' }];
    expect(read().choices).toEqual([]);
  });
  it('does not reuse occupied intervals or move a match, and appends after an earlier match', () => {
    const { read, other, match, a, b, venue } = setup();
    other.schedule = { ...match.schedule, venueId: venue.venueId, courtId: a.courtId, courtOrder: 1 };
    expect(read().choices.map((choice) => choice.courtId)).toEqual([b.courtId]);
    other.schedule.scheduledTime = '10:55';
    expect(read().choices.map((choice) => choice.courtId)).toEqual([b.courtId]);
    other.schedule.scheduledTime = '08:00';
    expect(read().choices.find((c) => c.courtId === a.courtId)?.courtOrder).toBe(2);
    defined(match.schedule).courtId = b.courtId;
    expect(read().reason).toBe('assigned');
  });
  it('rejects conflicting zones, malformed offers and event blackout dates', () => {
    const { read, tournamentRecord, match, venue } = setup();
    delete tournamentRecord.localTimeZone;
    venue.addresses = [{ timeZone: 'America/New_York' }];
    expect(read().choices).toHaveLength(2);
    venue.addresses.push({ timeZone: 'America/Chicago' });
    expect(read().reason).toBe('zone');
    tournamentRecord.localTimeZone = 'America/New_York';
    expect(read().choices).toHaveLength(2);
    defined(match.schedule).scheduledTime = '11:00:00';
    expect(read().choices).toEqual([]);
    defined(match.schedule).scheduledTime = '11:00';
    defined(tournamentRecord.events?.[0]).activeDates = ['2030-01-04'];
    expect(read().choices).toEqual([]);
  });

  it('cannot schedule players who have another simultaneous match in a different event', () => {
    const { read, tournamentRecord } = setup();
    const events = defined(tournamentRecord.events);
    const other = structuredClone(defined(events[0]));
    other.eventId = 'second-event';
    const draw = defined(other.drawDefinitions?.[0]);
    draw.drawId = 'second-draw';
    const structure = defined(draw.structures?.[0]);
    if (!('matchUps' in structure)) throw Error('Expected first round');
    for (const row of defined(structure.matchUps)) {
      row.matchUpId = 'second-' + row.matchUpId;
      if (row.schedule) row.schedule.scheduledTime = '11:30';
    }
    events.push(other);
    expect(read().choices).toEqual([]);
    for (const row of defined(structure.matchUps)) if (row.schedule) row.schedule.scheduledTime = '16:00';
    expect(read().choices).toHaveLength(2);
  });

  it('rejects uncoordinated facilities, missing zones, locks and played matches', () => {
    const { read, match, tournamentRecord, venue } = setup();
    tournamentRecord.linkedTournamentIds = ['peer'];
    expect(read().reason).toBe('shared');
    tournamentRecord.linkedTournamentIds = [];
    venue.facilityId = 'shared';
    expect(read().choices).toEqual([]);
    delete venue.facilityId;
    defined(match.schedule).lock = { reason: 'finalized' };
    expect(read().choices).toEqual([]);
    delete defined(match.schedule).lock;
    match.matchUpStatus = 'IN_PROGRESS';
    expect(read().choices).toEqual([]);
    match.matchUpStatus = 'TO_BE_PLAYED';
    delete tournamentRecord.localTimeZone;
    expect(read().reason).toBe('zone');
  });
});
