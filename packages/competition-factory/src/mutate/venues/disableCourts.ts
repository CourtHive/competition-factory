import { resolveTournamentRecords } from '@Helpers/parameters/resolveTournamentRecords';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { decorateResult } from '@Functions/global/decorateResult';
import { modifiedVenueNotices, venueSnapshot } from './venueNotices';

// constants
import { COURT_IDS, TOURNAMENT_RECORDS } from '@Constants/attributeConstants';
import { COURT_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DISABLED } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Court, Tournament } from '@Types/tournamentTypes';

type DisableCourtsArgs = {
  tournamentRecords: TournamentRecords;
  tournamentId?: string;
  courtIds: string[];
  dates?: string[];
};

export function disableCourts(params: DisableCourtsArgs) {
  const { courtIds, dates } = params;
  const tournamentRecords = resolveTournamentRecords(params);
  const paramsToCheck = [{ [TOURNAMENT_RECORDS]: true, [COURT_IDS]: true }];
  const paramCheck = checkRequiredParameters(params, paramsToCheck);
  if (paramCheck.error) return paramCheck;

  // every courtId must name a court of some record before any court is disabled; an unknown id is refused, not skipped
  const knownCourtIds = new Set(
    Object.values(tournamentRecords).flatMap((tournamentRecord) =>
      (tournamentRecord?.venues ?? []).flatMap((venue) => (venue?.courts ?? []).map((court) => court?.courtId)),
    ),
  );
  const unknownCourtIds = courtIds.filter((courtId) => !knownCourtIds.has(courtId));
  if (unknownCourtIds.length)
    return decorateResult({ result: { error: COURT_NOT_FOUND }, context: { courtIds: unknownCourtIds } });

  for (const tournamentRecord of Object.values(tournamentRecords)) {
    const snapshot = venueSnapshot(tournamentRecord);
    courtsDisable({ tournamentRecord, courtIds, dates });
    modifiedVenueNotices({ tournamentRecord, snapshot });
  }

  return { ...SUCCESS };
}

function courtsDisable({
  tournamentRecord,
  courtIds,
  dates,
}: Pick<DisableCourtsArgs, 'courtIds' | 'dates'> & { tournamentRecord: Tournament }) {
  const disabledValue = Array.isArray(dates) && dates.length ? { dates } : true;
  const disableCourt = (court: Court) =>
    setFirstClassOrExtension({
      element: court,
      attribute: 'disabled',
      name: DISABLED,
      value: disabledValue,
      creationTime: false,
    });

  for (const venue of tournamentRecord.venues ?? []) {
    for (const court of venue.courts ?? []) {
      if (courtIds?.includes(court.courtId)) {
        const result = disableCourt(court);
        if (result.error) return result;
      }
    }
  }

  return { ...SUCCESS };
}
