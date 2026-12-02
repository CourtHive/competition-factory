import { scheduleProfileVNext } from './pipeline/scheduleProfile';

// constants and types
import { TournamentRecords } from '@Types/factoryTypes';

type ScheduleProfileRoundsArgs = {
  checkPotentialRequestConflicts?: boolean;
  /** schedule rounds on dates their event does not play, and warn (EVENT_DATE_INACTIVE), rather than skip them */
  allowInactiveEventDates?: boolean;
  tournamentRecords: TournamentRecords;
  excludeNoDateCompleted?: boolean;
  clearScheduleDates?: boolean | string[];
  excludePriorDates?: boolean;
  scheduleDates?: string[];
  periodLength?: number;
  courtIds?: string[];
  /** this run's daily limits in place of the records' (a what-if, never stored); `{}` enforces none */
  matchUpDailyLimits?: { [matchUpType: string]: number };
  dryRun?: boolean;
};

/** The profile scheduler: the scheduling pipeline's view → plan → write (`pipeline/`, scheduling-pipeline.md § 4). */
export function scheduleProfileRounds(params: ScheduleProfileRoundsArgs) {
  return scheduleProfileVNext(params);
}
