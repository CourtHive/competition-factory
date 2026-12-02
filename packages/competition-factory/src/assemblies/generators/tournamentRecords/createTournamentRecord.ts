import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { extensionConstants } from '@Constants/extensionConstants';
import { defaultsHash } from '@Fixtures/policies/defaultsHash';
import { factoryVersion } from '@Functions/global/factoryVersion';
import { isValidExtension } from '@Validators/isValidExtension';
import { canonicalDate } from '@Tools/canonicalClock';
import { nowMs } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

import { isValidIANATimeZone } from '@Tools/timeZone';

// constants and types
import { type ErrorType, INVALID_DATE, INVALID_TIME_ZONE } from '@Constants/errorConditionConstants';
import type { TournamentRecords } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

/** the new record's attributes; the engine's own state keys are ignored */
type CreateTournamentRecordArgs = Partial<Tournament> & {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  activeTournamentId?: string;
};

/** the new record, or the refusal of an invalid date, active date or time zone */
export type CreateTournamentRecordResult =
  (Tournament & { error?: undefined }) | ({ error: ErrorType } & { [K in keyof Tournament]?: undefined });

export function createTournamentRecord(params?: CreateTournamentRecordArgs): CreateTournamentRecordResult {
  const { tournamentRecord, tournamentRecords, activeTournamentId, ...attributes } = params ?? {};
  attributes.tournamentId ??= UUID();
  if (attributes.startDate && !canonicalDate(attributes.startDate)) {
    return { error: INVALID_DATE };
  }

  if (attributes.endDate && !canonicalDate(attributes.endDate)) {
    return { error: INVALID_DATE };
  }

  if (attributes.activeDates) {
    // a string each, once canonicalDate (strings only) has passed every one below
    const activeDates = attributes.activeDates.filter(Boolean) as string[];
    if (!activeDates.every((d) => !!canonicalDate(d))) {
      return { error: INVALID_DATE };
    }
    if (activeDates.length) {
      // derive startDate/endDate from activeDates if not provided
      const sorted = [...activeDates].sort();
      attributes.startDate ??= sorted[0];
      attributes.endDate ??= sorted[sorted.length - 1];

      const validStart = activeDates.every((d) => new Date(d) >= new Date(attributes.startDate!));
      const validEnd = activeDates.every((d) => new Date(d) <= new Date(attributes.endDate!));
      if (!validStart || !validEnd) return { error: INVALID_DATE };
    }
    attributes.activeDates = activeDates;
  }

  if (attributes.localTimeZone && !isValidIANATimeZone(attributes.localTimeZone)) {
    return { error: INVALID_TIME_ZONE };
  }

  // `isValidExtension` takes `{ extension }`: given each element directly it accepted only a wrapper
  // `{ extension }` (and kept the wrapper) and dropped every well-formed extension (2026-10-17, M18)
  if (attributes.extensions) {
    attributes.extensions = attributes.extensions.filter((extension) => isValidExtension({ extension }));
  }

  // the creating factory is on file from the start; every later write refreshes `version` and keeps `createdVersion`.
  // So are the engine defaults the record relies on for every policy type it does not pin: `defaultsHash`, one
  // build-time string. A `factory` the caller supplies is history and is kept as given, never backfilled.
  const { FACTORY } = extensionConstants;
  if (!firstClassOrExtension({ element: attributes, attribute: 'factory', name: FACTORY })) {
    const version = factoryVersion();
    setFirstClassOrExtension({
      value: { createdVersion: version, version, timeStamp: nowMs(), defaultsHash },
      element: attributes,
      attribute: 'factory',
      name: FACTORY,
    });
  }

  return { ...attributes } as Tournament; // tournamentId is minted above
}
