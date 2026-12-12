import { groupLeafFingerprint, modifyTournamentDetailNotice } from '@Mutate/tournaments/tournamentDetailNotice';
import { firstClassGroupLeafOrExtension } from '@Helpers/extensions/firstClassGroupLeafOrExtension';
import { setGroupLeafOrExtension } from '@Mutate/extensions/setGroupLeafOrExtension';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { findExtension } from '@Helpers/extensions/findExtension';
import { addExtension } from '@Mutate/extensions/addExtension';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { findEvent } from '@Acquire/findEvent';

// constants and types
import type { Event, Tournament, TournamentScheduleTiming } from '@Types/tournamentTypes';
import { SCHEDULE_TIMING } from '@Constants/extensionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EVENT_NOT_FOUND,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  MISSING_TOURNAMENT_RECORDS,
} from '@Constants/errorConditionConstants';
import type {
  SchedulingCategoryTimes,
  SchedulingFormatRecoveryTimes,
  SchedulingRecoveryTimes,
  TournamentRecords,
} from '@Types/factoryTypes';

type ModifyMatchUpFormatTimingArgs = {
  tournamentRecords?: TournamentRecords;
  tournamentRecord?: Tournament;
  /** only this tournament's record is written */
  tournamentId?: string;
  /** write the event's own timing rather than the tournament's */
  eventId?: string;
  matchUpFormat: string;
  /** every entry names a category (`categoryNames` / `categoryTypes`); one naming neither is refused */
  averageTimes?: SchedulingCategoryTimes[];
  /** every entry names a category (`categoryNames` / `categoryTypes`); one naming neither is refused */
  recoveryTimes?: SchedulingRecoveryTimes[];
};

export function modifyMatchUpFormatTiming(params: ModifyMatchUpFormatTimingArgs) {
  const { matchUpFormat, recoveryTimes, averageTimes, tournamentId, eventId } = params;

  const tournamentRecords =
    params?.tournamentRecords ??
    (params?.tournamentRecord && {
      [params.tournamentRecord.tournamentId]: params.tournamentRecord,
    }) ??
    {};

  if (!Object.keys(tournamentRecords).length) return { error: MISSING_TOURNAMENT_RECORDS };

  const tournamentIds = Object.keys(tournamentRecords).filter(
    (currentTournamentId) => !tournamentId || tournamentId === currentTournamentId,
  );

  if (tournamentId && !tournamentIds.includes(tournamentId)) return { error: INVALID_VALUES };

  // checked before any record is written: an entry naming no category was dropped while the rest were written
  // named context keys, not computed ones: a computed key widens the public result to an index signature
  const averageTimesProblem = unnamedCategoryEntry(averageTimes);
  if (averageTimesProblem) {
    return {
      error: INVALID_VALUES,
      info: averageTimesProblem.info,
      context: { averageTimes: averageTimesProblem.value },
    };
  }
  const recoveryTimesProblem = unnamedCategoryEntry(recoveryTimes);
  if (recoveryTimesProblem) {
    return {
      error: INVALID_VALUES,
      info: recoveryTimesProblem.info,
      context: { recoveryTimes: recoveryTimesProblem.value },
    };
  }

  // With an `eventId` only the records that hold the event are written, and the event is found before anything is.
  // Each record was written on its own: with several loaded, every record lacking the event had its TOURNAMENT-level
  // timing changed, and an event found in none returned EVENT_NOT_FOUND after those writes (a bug).
  const targets = tournamentIds
    .map((currentTournamentId) => {
      const tournamentRecord = tournamentRecords[currentTournamentId];
      return { tournamentRecord, event: eventId ? findEvent({ tournamentRecord, eventId }).event : undefined };
    })
    .filter(({ event }) => !eventId || event);
  if (eventId && !targets.length) return { error: EVENT_NOT_FOUND };

  for (const { tournamentRecord, event } of targets) {
    const result = modifyTiming({
      tournamentRecord,
      event,

      matchUpFormat,
      averageTimes,
      recoveryTimes,
    });
    if (result.error) return result;
  }

  return { ...SUCCESS };
}

function modifyTiming({
  tournamentRecord,
  recoveryTimes,
  matchUpFormat,
  averageTimes,
  event,
}: Pick<ModifyMatchUpFormatTimingArgs, 'averageTimes' | 'matchUpFormat' | 'recoveryTimes'> & {
  event?: Event;
  tournamentRecord: Tournament;
}) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const name = SCHEDULE_TIMING;

  if (event) {
    const { extension } = findExtension({ element: event, name });
    const eventScheduling = extension?.value ?? {};
    const value = modifyScheduling({
      ...eventScheduling,
      matchUpFormat,
      averageTimes,
      recoveryTimes,
    });
    const before = JSON.stringify(extension?.value);
    addExtension({ element: event, extension: { name, value } });
    if (JSON.stringify(value) !== before) {
      modifyEventNotice({ tournamentId: tournamentRecord.tournamentId, event });
    }
  } else {
    // CODES: tournament-level SCHEDULE_TIMING → tournamentRecord.scheduling.timing
    const tournamentScheduling =
      firstClassGroupLeafOrExtension({
        element: tournamentRecord,
        groupAttribute: 'scheduling',
        leafAttribute: 'timing',
        name,
      }) ?? {};
    const value = modifyScheduling({
      ...tournamentScheduling,
      matchUpFormat,
      averageTimes,
      recoveryTimes,
    });
    const surface = { element: tournamentRecord, groupAttribute: 'scheduling', leafAttribute: 'timing', name };
    const before = groupLeafFingerprint(surface);
    // a copy, as addExtension stores for an event: the caller's averageTimes / recoveryTimes entries are not stored
    setGroupLeafOrExtension({ ...surface, value: makeDeepCopy(value, false, true) });
    if (groupLeafFingerprint(surface) !== before) {
      modifyTournamentDetailNotice({ tournamentRecord, detail: { scheduleTiming: value } });
    }
  }

  return { ...SUCCESS };
}

// an averageTimes / recoveryTimes entry this method writes names the categories it applies to
// an entry of averageTimes / recoveryTimes that names no category (or a value that is not a list), refused before any write
function unnamedCategoryEntry(times: unknown): { value: unknown; info?: string } | undefined {
  if (times === undefined || times === null) return undefined;
  if (!Array.isArray(times)) return { value: times };
  const entry = (times as SchedulingCategoryTimes[]).find((item) => !namesCategory(item));
  return entry === undefined ? undefined : { value: entry, info: 'each entry names categoryNames or categoryTypes' };
}

function namesCategory(entry?: SchedulingCategoryTimes | null) {
  return !!(entry?.categoryNames?.length || entry?.categoryTypes?.length);
}

type RecoveryRule = Omit<SchedulingFormatRecoveryTimes, 'matchUpFormatCodes'> & {
  matchUpFormatCodes?: string[];
  averageTimes?: { greaterThan?: number; lessThan?: number };
};

export function modifyScheduling<T extends RecoveryRule>(
  params: Omit<TournamentScheduleTiming, 'matchUpRecoveryTimes'> & { matchUpRecoveryTimes?: T[] } & Pick<
      ModifyMatchUpFormatTimingArgs,
      'averageTimes' | 'matchUpFormat' | 'recoveryTimes'
    >,
) {
  const { matchUpFormat } = params;
  // stored rule lists that are not lists are read as empty; a rule naming no formats (a minutes-range recovery rule)
  // is kept as it stands
  const matchUpAverageTimes = Array.isArray(params.matchUpAverageTimes) ? params.matchUpAverageTimes : [];
  const matchUpRecoveryTimes = Array.isArray(params.matchUpRecoveryTimes) ? params.matchUpRecoveryTimes : [];

  let { averageTimes: formatAverageTimes, recoveryTimes: formatRecoveryTimes } = params;

  // an entry naming no category is refused by modifyMatchUpFormatTiming before it reaches here
  formatAverageTimes = (formatAverageTimes ?? []).filter(namesCategory);
  // if there are formatAverageTimes specified...
  const updatedMatchUpAverageTimes =
    formatAverageTimes?.length &&
    matchUpAverageTimes
      .map((definition) =>
        // filter out any existing definitions for this matchUpFormat
        definition?.matchUpFormatCodes?.includes(matchUpFormat)
          ? {
              ...definition,
              matchUpFormatCodes: definition.matchUpFormatCodes?.filter((code) => code !== matchUpFormat),
            }
          : definition,
      )
      // filter out any definitions that no longer have matchUpFormatCodes
      .filter((definition) => definition?.matchUpFormatCodes?.length)
      .concat({
        matchUpFormatCodes: [matchUpFormat],
        averageTimes: formatAverageTimes,
      });

  formatRecoveryTimes = (formatRecoveryTimes ?? []).filter(namesCategory);
  // if there are formatRecoveryTimes specified...
  const updatedMatchUpRecoveryTimes =
    formatRecoveryTimes?.length &&
    matchUpRecoveryTimes
      .map<T | SchedulingFormatRecoveryTimes>((definition) =>
        // filter out any existing definitions for this matchUpFormat
        definition?.matchUpFormatCodes?.includes(matchUpFormat)
          ? {
              ...definition,
              matchUpFormatCodes: definition.matchUpFormatCodes?.filter((code) => code !== matchUpFormat) as string[],
            }
          : definition,
      )
      // filter out any definitions that no longer have matchUpFormatCodes OR averageTimes
      // recoveryTimes can be keyed to averageTimes instead of matchUpFormats...
      .filter((definition?: RecoveryRule) => definition?.matchUpFormatCodes?.length || definition?.averageTimes)
      .concat({
        matchUpFormatCodes: [matchUpFormat],
        recoveryTimes: formatRecoveryTimes,
      });

  return {
    matchUpAverageTimes:
      ((updatedMatchUpAverageTimes as { length?: number })?.length && updatedMatchUpAverageTimes) ||
      matchUpAverageTimes,
    matchUpRecoveryTimes:
      ((updatedMatchUpRecoveryTimes as { length?: number })?.length && updatedMatchUpRecoveryTimes) ||
      matchUpRecoveryTimes,
  };
}
