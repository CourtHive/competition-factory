import { getTournamentTimeZone, timeZoneFromVenues } from '@Query/tournaments/getTournamentTimeZone';
import { getParticipantSignedInOnDate } from '@Query/participant/presence';
import { utcToWallClock } from '@Tools/timeZone';

// constants and types
import type { Tournament } from '@Types/tournamentTypes';

type Request = { tournamentRecord: Tournament; venueId: string; occurredAt: string; participantIds: string[] };

/** Tournament attendance for the named venue's calendar day. Never infer attendance from yesterday. */
export function operatorArrival({ tournamentRecord, venueId, occurredAt, participantIds }: Request) {
  const venues = tournamentRecord.venues?.filter((v) => v.venueId === venueId);
  if (!venueId || venues?.length !== 1 || !Number.isFinite(Date.parse(occurredAt))) return;
  // Only an absent venue clock inherits the tournament day. A configured but
  // conflicting or invalid venue zone must not silently change the day of an attestation.
  const hasVenueZone = venues[0].addresses?.some((address) => address?.timeZone);
  const { timeZone } = hasVenueZone ? timeZoneFromVenues(venues) : getTournamentTimeZone({ tournamentRecord });
  if (!timeZone) return;
  const local = utcToWallClock(occurredAt, timeZone);
  if ('error' in local) return;
  const { date } = local;
  const { startDate, endDate, activeDates } = tournamentRecord;
  if (
    !startDate ||
    !endDate ||
    date < startDate ||
    date > endDate ||
    (activeDates?.length && !activeDates.some((d) => d === date))
  )
    return;
  const participants: { participantId: string; present: boolean }[] = [];
  for (const participantId of new Set(participantIds)) {
    const state = getParticipantSignedInOnDate({ tournamentRecord, participantId, date, timeZone });
    if (state.error || typeof state.signedIn !== 'boolean') return;
    participants.push({ participantId, present: state.signedIn });
  }
  return { venueId, venueName: venues[0].venueName, timeZone, date, participants };
}
