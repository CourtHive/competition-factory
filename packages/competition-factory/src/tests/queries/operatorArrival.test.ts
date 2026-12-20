import { modifyParticipantsSignInStatus } from '@Mutate/participants/modifyParticipantsSignInStatus';
import { getParticipantPresence } from '@Acquire/presenceAttestations';
import { operatorArrival } from '@Query/participant/operatorArrival';
import { mocksEngine } from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

// constants and types
import { SIGNED_IN, SIGNED_OUT } from '@Constants/participantConstants';

function setup() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 912,
    startDate: '2030-01-02',
    endDate: '2030-01-04',
    drawProfiles: [{ drawSize: 4 }],
    venueProfiles: [{ courtsCount: 1 }],
  });
  tournamentRecord.localTimeZone = 'Pacific/Honolulu';
  const venue = defined(tournamentRecord.venues?.[0]);
  venue.addresses = [{ timeZone: 'Pacific/Kiritimati' }];
  const participant = defined(tournamentRecord.participants?.[0]);
  const core = { tournamentRecord, participantIds: [participant.participantId] };
  const write = (occurredAt: string, date: string, signInState = SIGNED_IN) =>
    modifyParticipantsSignInStatus({ ...core, signInState, occurredAt, arrivalDay: { date, venueId: venue.venueId } });
  const read = (occurredAt: string) => operatorArrival({ ...core, venueId: venue.venueId, occurredAt });
  return { venue, write, read, participant, core };
}
describe('tournament attendance at a venue-local day boundary', () => {
  it('records a fresh day without an overnight departure, and deduplicates on the same day', () => {
    const { write, read, participant, core } = setup();
    const before = '2030-01-02T09:59:00Z',
      after = '2030-01-02T10:00:01Z';
    expect(write(before, '2030-01-02')).toMatchObject({ success: true });
    expect(read(after)).toMatchObject({ date: '2030-01-03', participants: [{ present: false }] });
    expect(write(after, '2030-01-02').error).toBeDefined();
    expect(write(after, '2030-01-03')).toMatchObject({ success: true });
    expect(write('2030-01-02T10:05:00Z', '2030-01-03')).toMatchObject({ success: true });
    expect(getParticipantPresence(participant)).toHaveLength(2);
    expect(read(after)?.participants[0].present).toBe(true);
    expect(write('2030-01-02T10:15:00Z', '2030-01-03', SIGNED_OUT)).toMatchObject({ success: true });
    expect(read(after)?.participants[0].present).toBe(false);
    expect(write('2030-01-02T10:25:00Z', '2030-01-03')).toMatchObject({ success: true });
    expect(
      modifyParticipantsSignInStatus({ ...core, signInState: SIGNED_IN, occurredAt: '2030-01-03T10:25:00Z' }),
    ).toMatchObject({ success: true });
    expect(getParticipantPresence(participant)).toHaveLength(4);
  });
  it('refuses missing and conflicting venue zones and out-of-tournament dates', () => {
    const { venue, write, participant } = setup();
    expect(write('2030-01-05T00:00:00Z', '2030-01-05').error).toBeDefined();
    venue.addresses?.push({ timeZone: 'America/New_York' });
    expect(write('2030-01-02T12:00:00Z', '2030-01-03').error).toBeDefined();
    venue.addresses = [];
    expect(write('2030-01-02T12:00:00Z', '2030-01-03').error).toBeDefined();
    expect(getParticipantPresence(participant)).toHaveLength(0);
  });
});
