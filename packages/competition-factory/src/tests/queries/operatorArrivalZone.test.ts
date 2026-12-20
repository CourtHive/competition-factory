import { modifyParticipantsSignInStatus } from '@Mutate/participants/modifyParticipantsSignInStatus';
import { getParticipantPresence } from '@Acquire/presenceAttestations';
import { operatorArrival } from '@Query/participant/operatorArrival';
import { mocksEngine } from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

// constants and types
import { SIGNED_IN, SIGNED_OUT } from '@Constants/participantConstants';

const tournamentZone = 'America/Los_Angeles';
const before = '2030-01-03T07:59:59Z';
const after = '2030-01-03T08:00:00Z';
const first = '2030-01-02';
const second = '2030-01-03';

function fixture() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 915,
    startDate: first,
    endDate: second,
    drawProfiles: [{ drawSize: 4 }],
    venueProfiles: [{ courtsCount: 1 }],
  });
  tournamentRecord.localTimeZone = tournamentZone;
  const venue = defined(tournamentRecord.venues?.[0]);
  venue.addresses = [];
  const participant = defined(tournamentRecord.participants?.[0]);
  const params = { tournamentRecord, participantIds: [participant.participantId] };
  const { venueId } = venue;
  const read = (occurredAt: string) => operatorArrival({ ...params, venueId, occurredAt });
  const write = (occurredAt: string, date: string, signInState = SIGNED_IN) =>
    modifyParticipantsSignInStatus({ ...params, occurredAt, signInState, arrivalDay: { venueId, date } });
  return { venue, tournamentRecord, participant, read, write };
}

describe('attendance when a venue has no time zone', () => {
  it('uses the tournament clock for both the daily read and arrival or departure', () => {
    const { read, write, participant, venue } = fixture();
    expect(read(before)).toMatchObject({ date: first, timeZone: tournamentZone });
    venue.addresses = [{ addressLine1: 'Court entrance' }];
    expect(write(before, first)).toMatchObject({ success: true });
    expect(read(before)?.participants[0].present).toBe(true);
    expect(read(after)).toMatchObject({ date: second, timeZone: tournamentZone, participants: [{ present: false }] });
    expect(write(after, first).error).toBeDefined();
    expect(write(after, second)).toMatchObject({ success: true });
    expect(write(after, second)).toMatchObject({ success: true });
    expect(read(after)?.participants[0].present).toBe(true);
    const departure = '2030-01-03T09:00:00Z';
    expect(write(departure, second, SIGNED_OUT)).toMatchObject({ success: true });
    expect(read(departure)?.participants[0].present).toBe(false);
    expect(getParticipantPresence(participant)).toHaveLength(3);
  });

  it('keeps an explicit venue clock ahead of the tournament and rejects conflicting venue clocks', () => {
    const { read, write, venue } = fixture();
    const timeZone = 'Asia/Tokyo';
    venue.addresses = [{ timeZone }];
    expect(read(before)).toMatchObject({ date: second, timeZone });
    expect(write(before, first).error).toBeDefined();
    venue.addresses.push({ timeZone: tournamentZone });
    expect(read(before)).toBeUndefined();
    expect(write(before, first).error).toBeDefined();
  });

  it('uses the same inferred tournament zone as Today and never substitutes device time', () => {
    const { tournamentRecord, read, write, venue } = fixture();
    delete tournamentRecord.localTimeZone;
    expect(read(before)).toBeUndefined();
    expect(write(before, first).error).toBeDefined();
    tournamentRecord.venues?.push({ venueId: 'other', addresses: [{ timeZone: tournamentZone }] });
    expect(read(before)).toMatchObject({ timeZone: tournamentZone, date: first });
    tournamentRecord.venues?.push({ venueId: 'another', addresses: [{ timeZone: 'Europe/Paris' }] });
    expect(read(before)).toBeUndefined();
    tournamentRecord.localTimeZone = tournamentZone;
    venue.addresses = [{ timeZone: 'Unknown/Invalid' }];
    expect(read(before)).toBeUndefined();
  });
});
