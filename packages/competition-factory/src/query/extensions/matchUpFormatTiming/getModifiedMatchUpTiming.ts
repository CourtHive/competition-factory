import { findMatchupFormatAverageTimes, findMatchupFormatRecoveryTimes } from '@Acquire/findMatchUpFormatTimes';
import { firstClassGroupLeafOrExtension } from '@Helpers/extensions/firstClassGroupLeafOrExtension';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { isWellFormedMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { findExtension } from '@Helpers/extensions/findExtension';

// constants and types
import { INVALID, MATCHUP_FORMAT, TOURNAMENT_RECORD, VALIDATE } from '@Constants/attributeConstants';
import { ResultType, SchedulingCategoryTimes, SchedulingRecoveryTimes } from '@Types/factoryTypes';
import { Event, Tournament, TournamentScheduleTiming } from '@Types/tournamentTypes';
import { UNRECOGNIZED_MATCHUP_FORMAT } from '@Constants/errorConditionConstants';
import { SCHEDULE_TIMING } from '@Constants/extensionConstants';

type GetModifiedMatchUpFormatTimingArgs = {
  tournamentRecord: Tournament;
  matchUpFormat: string;
  event: Event;
};

export function getModifiedMatchUpFormatTiming(params: GetModifiedMatchUpFormatTimingArgs): ResultType & {
  matchUpFormat?: string;
  recoveryTimes?: SchedulingRecoveryTimes[];
  averageTimes?: SchedulingCategoryTimes[];
} {
  const paramCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORD]: true },
    {
      [VALIDATE]: (matchUpFormat: string) => isWellFormedMatchUpFormat({ matchUpFormat }),
      [INVALID]: UNRECOGNIZED_MATCHUP_FORMAT,
      [MATCHUP_FORMAT]: true,
    },
  ]);
  if (paramCheck.error) return paramCheck;

  const { tournamentRecord, matchUpFormat, event } = params;

  const { extension: eventExtension } = findExtension<TournamentScheduleTiming>({
    name: SCHEDULE_TIMING,
    element: event,
  });
  const eventScheduling = eventExtension?.value;

  // CODES: tournament-level timing is now `tournamentRecord.scheduling.timing`
  const tournamentScheduling = firstClassGroupLeafOrExtension({
    element: tournamentRecord,
    groupAttribute: 'scheduling',
    leafAttribute: 'timing',
    name: SCHEDULE_TIMING,
  });

  const eventAverageTimes =
    eventScheduling?.matchUpAverageTimes &&
    findMatchupFormatAverageTimes({
      ...eventScheduling,
      matchUpFormat,
    });

  const tournamentAverageTimes =
    tournamentScheduling?.matchUpAverageTimes &&
    findMatchupFormatAverageTimes({
      ...tournamentScheduling,
      matchUpFormat,
    });

  const averageTimes = [eventAverageTimes, tournamentAverageTimes].find((f) => f);

  const eventRecoveryTimes =
    eventScheduling?.matchUpRecoveryTimes &&
    findMatchupFormatRecoveryTimes({
      ...eventScheduling,
      matchUpFormat,
    });

  const tournamentRecoveryTimes =
    tournamentScheduling?.matchUpRecoveryTimes &&
    findMatchupFormatRecoveryTimes({
      ...tournamentScheduling,
      matchUpFormat,
    });

  const recoveryTimes = [eventRecoveryTimes, tournamentRecoveryTimes].find((f) => f);

  return {
    matchUpFormat,
    recoveryTimes,
    averageTimes,
  };
}
