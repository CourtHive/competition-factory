import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { decorateResult } from '@Functions/global/decorateResult';
import { modifiedVenueNotices, venueSnapshot } from './venueNotices';

// constants
import { TOURNAMENT_RECORDS, VENUE_IDS } from '@Constants/attributeConstants';
import { VENUE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DISABLED } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

type DisableVenuesArgs = {
  tournamentRecords: TournamentRecords;
  tournamentId?: string;
  venueIds: string[];
};

export function disableVenues(params: DisableVenuesArgs) {
  const { tournamentRecords, tournamentId, venueIds } = params;
  const paramsToCheck = [{ [TOURNAMENT_RECORDS]: true, [VENUE_IDS]: true }];
  const paramCheck = checkRequiredParameters(params, paramsToCheck);
  if (paramCheck.error) return paramCheck;

  const tournamentIds = Object.keys(tournamentRecords).filter((id) => !tournamentId || id === tournamentId);

  // every venueId must name a venue of a targeted record before any venue is disabled; an unknown id is refused
  const knownVenueIds = new Set(
    tournamentIds.flatMap((id) => (tournamentRecords[id]?.venues ?? []).map((venue) => venue?.venueId)),
  );
  const unknownVenueIds = venueIds.filter((venueId) => !knownVenueIds.has(venueId));
  if (unknownVenueIds.length)
    return decorateResult({ result: { error: VENUE_NOT_FOUND }, context: { venueIds: unknownVenueIds } });

  for (const tournamentId of tournamentIds) {
    const tournamentRecord = tournamentRecords[tournamentId];
    const snapshot = venueSnapshot(tournamentRecord);
    venuesDisable({ tournamentRecord, venueIds });
    modifiedVenueNotices({ tournamentRecord, snapshot });
  }

  return { ...SUCCESS };
}

function venuesDisable({
  tournamentRecord,
  venueIds,
}: Pick<DisableVenuesArgs, 'venueIds'> & { tournamentRecord: Tournament }) {
  for (const venue of tournamentRecord.venues ?? []) {
    if (venueIds?.includes(venue.venueId)) {
      const result = setFirstClassOrExtension({
        element: venue,
        attribute: 'disabled',
        name: DISABLED,
        value: true,
        creationTime: false,
      });
      if (result.error) return result;
    }
  }

  return { ...SUCCESS };
}
