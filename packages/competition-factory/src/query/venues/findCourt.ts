import { getLinkedTournamentIds } from '@Query/tournaments/getLinkedTournamentIds';
import { decorateResult } from '@Functions/global/decorateResult';
import { requireParams } from '@Helpers/parameters/requireParams';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { COURT_NOT_FOUND, ErrorType } from '@Constants/errorConditionConstants';
import { TOURNAMENT_RECORD, COURT_ID } from '@Constants/attributeConstants';
import { Court, Tournament, Venue } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

export type FindCourtArgs = {
  tournamentRecords?: { [key: string]: Tournament };
  tournamentRecord?: Tournament;
  courtId: string;
};
export function findCourt({ tournamentRecords, tournamentRecord, courtId }: FindCourtArgs): {
  success?: boolean;
  error?: ErrorType;
  court?: Court;
  venue?: Venue;
} {
  const paramsCheck = requireParams({ tournamentRecord, courtId }, [TOURNAMENT_RECORD, COURT_ID]);
  if (paramsCheck.error) return paramsCheck;

  const stack = 'findCourt';

  let court, venue;

  (tournamentRecord!.venues ?? []).forEach((venueRecord) => {
    (venueRecord.courts ?? []).forEach((courtRecord) => {
      if (courtRecord.courtId === courtId) {
        court = courtRecord;
        venue = venueRecord;
      }
    });
  });

  if (court) {
    return { ...SUCCESS, court, venue };
  } else if (tournamentRecords) {
    // if tournamentRecords is provided then call is from competitionEngine
    const linkedTournamentIds =
      getLinkedTournamentIds({
        tournamentRecords,
      }).linkedTournamentIds ?? [];

    // TODO(B10): The query returns a map typed as an array. A record absent from that map throws below.
    const relevantIds = linkedTournamentIds[tournamentRecord!.tournamentId];

    // if there are linked tournaments search for the court in all linked tournaments. A QUERY: it used to add the
    // linked venue to tournamentRecord (the linked record's own object, so both records shared it); the one caller
    // that needs the venue on this record, assignMatchUpCourt, gets an owned copy through assignMatchUpVenue
    for (const tournamentId of relevantIds) {
      const record = tournamentRecords[tournamentId];
      const result = findCourt({ tournamentRecord: record, courtId });
      if (result.success) return { ...SUCCESS, court: result.court, venue: result.venue };
    }
  }

  // fall through to error condition
  return decorateResult({ result: { error: COURT_NOT_FOUND }, stack });
}

export function publicFindCourt(params: FindCourtArgs): ReturnType<typeof findCourt> {
  return makeDeepCopy(findCourt(params), false, true);
}
