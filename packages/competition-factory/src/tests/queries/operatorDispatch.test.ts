import { projectedTournamentRow } from '@Query/readModel/readModelRows';
import { operatorDispatch } from '@Query/matchUp/operatorPlacement';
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
  match.schedule = { ...match.schedule, courtId: a.courtId, courtOrder: 1, venueId: venue.venueId };
  const read = (now = Date.parse('2030-01-03T16:00:00Z')) => operatorDispatch({ tournamentRecord, target, now });
  return { read, tournamentRecord, match, other, a, b, venue };
}

describe('calling a scheduled match', () => {
  it('allows only a due assignment on the tournament day and never rewrites the record', () => {
    const { read, tournamentRecord, match } = setup();
    const before = structuredClone(tournamentRecord);
    expect(read()).toMatchObject({ ready: true });
    expect(read(Date.parse('2030-01-03T15:59:59Z')).reason).toBe('early');
    expect(read(Date.parse('2030-01-04T16:00:00Z')).ready).toBe(false);
    expect(tournamentRecord).toEqual(before);
    defined(match.schedule).calledAt = '2030-01-03T16:00:00Z';
    expect(read()).toMatchObject({ ready: false, calledAt: '2030-01-03T16:00:00Z' });
  });
  it('cannot skip a court queue, overrun the next booking, or displace an active match', () => {
    const { read, match, other } = setup();
    defined(match.schedule).courtOrder = 2;
    other.schedule = { ...match.schedule, scheduledTime: '08:00', courtOrder: 1 };
    expect(read().ready).toBe(false);
    other.schedule = { ...match.schedule, scheduledTime: '11:05', courtOrder: 3 };
    expect(read().ready).toBe(false);
    other.schedule.scheduledTime = '16:00';
    expect(read().ready).toBe(true);
    other.schedule.calledAt = '2030-01-03T15:30:00Z';
    expect(read().ready).toBe(false);
  });
  it('refuses disabled or missing courts, missing clocks, and a match already started', () => {
    const { read, match, a, tournamentRecord } = setup();
    a.disabled = { dates: [date] };
    expect(read().ready).toBe(false);
    delete a.disabled;
    match.matchUpStatus = 'IN_PROGRESS';
    expect(read().ready).toBe(false);
    match.matchUpStatus = 'TO_BE_PLAYED';
    delete tournamentRecord.localTimeZone;
    expect(read().reason).toBe('zone');
    delete defined(match.schedule).courtId;
    expect(read().reason).toBe('unassigned');
  });
});

it('clears a previous tournament clock when the venue becomes ambiguous', () => {
  const { tournamentRecord, venue } = setup();
  expect(projectedTournamentRow(tournamentRecord).operator_time_zone).toBe('America/New_York');
  delete tournamentRecord.localTimeZone;
  venue.addresses = [{ timeZone: 'America/Chicago' }, { timeZone: 'America/New_York' }];
  expect(projectedTournamentRow(tournamentRecord).operator_time_zone).toBeNull();
});
