import { resolveTournamentRecords } from '@Helpers/parameters/resolveTournamentRecords';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { modifiedVenueNotices, venueSnapshot } from './venueNotices';

// constants
import { COURT_IDS, TOURNAMENT_RECORDS } from '@Constants/attributeConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import { DISABLED } from '@Constants/extensionConstants';
import type { Tournament } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

type EnableCourtsArgs = {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  tournamentId?: string;
  /** enable every court; `courtIds` is then not required */
  enableAll?: boolean;
  courtIds?: string[];
  /** enable only these dates of a court disabled by date */
  dates?: string[];
};

export function enableCourts(params: EnableCourtsArgs) {
  const tournamentRecords = resolveTournamentRecords(params);
  const paramsToCheck: { [key: string]: boolean }[] = [{ [TOURNAMENT_RECORDS]: true }];
  !params.enableAll && paramsToCheck.push({ [COURT_IDS]: true });
  const paramCheck = checkRequiredParameters(params, paramsToCheck);
  if (paramCheck.error) return paramCheck;

  const { enableAll, courtIds, dates } = params;
  for (const tournamentRecord of Object.values(tournamentRecords)) {
    const snapshot = venueSnapshot(tournamentRecord);
    courtsEnable({ tournamentRecord, courtIds, enableAll, dates });
    modifiedVenueNotices({ tournamentRecord, snapshot });
  }

  return { ...SUCCESS };
}

function courtsEnable({
  tournamentRecord,
  courtIds,
  enableAll,
  dates,
}: Pick<EnableCourtsArgs, 'courtIds' | 'dates' | 'enableAll'> & { tournamentRecord: Tournament }) {
  for (const venue of tournamentRecord.venues ?? []) {
    for (const court of venue.courts ?? []) {
      if (enableAll || courtIds?.includes(court.courtId))
        if (Array.isArray(dates)) {
          const value = firstClassOrExtension({ element: court, attribute: 'disabled', name: DISABLED });

          if (value) {
            if (Array.isArray(value.dates)) {
              value.dates = value.dates.filter((date: string) => !dates.includes(date));
            }
            setFirstClassOrExtension({
              element: court,
              attribute: 'disabled',
              name: DISABLED,
              value,
              creationTime: false,
            });
          }
        } else {
          setFirstClassOrExtension({ element: court, attribute: 'disabled', name: DISABLED, value: undefined });
        }
    }
  }

  return { ...SUCCESS };
}
