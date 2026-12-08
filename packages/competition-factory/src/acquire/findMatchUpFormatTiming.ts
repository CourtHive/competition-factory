import { isWellFormedMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { findEvent } from './findEvent';
import {
  getMatchUpFormatTiming,
  type matchUpFormatTimes,
} from '@Query/extensions/matchUpFormatTiming/getMatchUpFormatTiming';

// constants and types
import { UNRECOGNIZED_MATCHUP_FORMAT } from '@Constants/errorConditionConstants';
import { Tournament, EventTypeUnion } from '@Types/tournamentTypes';

type FindMatchUpFormatTiming = {
  tournamentRecords: { [key: string]: Tournament };
  defaultRecoveryMinutes?: number;
  defaultAverageMinutes?: number;
  matchUpFormat: string;
  categoryName?: string;
  categoryType?: string;
  tournamentId: string;
  eventType?: EventTypeUnion;
  eventId?: string;
  /** the matchUp's draw: its scheduling policy wins over the event's and the tournament's */
  drawId?: string;
};
export function findMatchUpFormatTiming({
  defaultRecoveryMinutes = 0,
  defaultAverageMinutes,
  tournamentRecords,
  matchUpFormat,
  categoryName,
  categoryType,
  tournamentId,
  eventType,
  eventId,
  drawId,
}: FindMatchUpFormatTiming) {
  if (!isWellFormedMatchUpFormat({ matchUpFormat })) return { error: UNRECOGNIZED_MATCHUP_FORMAT };

  const tournamentIds = Object.keys(tournamentRecords).filter(
    (currentTournamentId) => !tournamentId || currentTournamentId === tournamentId,
  );

  let timing: ReturnType<typeof matchUpFormatTimes> | undefined;
  tournamentIds.forEach((currentTournamentId) => {
    if (timing) return;
    const tournamentRecord = tournamentRecords[currentTournamentId];
    const found = eventId || drawId ? findEvent({ tournamentRecord, eventId, drawId }) : undefined;
    const event = found?.event;
    timing = getMatchUpFormatTiming({
      drawDefinition: drawId ? found?.drawDefinition : undefined,
      tournamentRecord,
      matchUpFormat,
      categoryName,
      categoryType,
      eventType,
      event,
    });
    return timing?.averageMinutes || timing?.recoveryMinutes;
  });

  // a timing of 0 minutes is a value the policy states, not an absent one: only absent minutes take the defaults
  return {
    recoveryMinutes: timing?.recoveryMinutes ?? defaultRecoveryMinutes,
    averageMinutes: timing?.averageMinutes ?? defaultAverageMinutes,
    typeChangeRecoveryMinutes: timing?.typeChangeRecoveryMinutes ?? timing?.recoveryMinutes ?? defaultRecoveryMinutes,
    // minimum rest across a day boundary (category-dependent; undefined when no policy configures it: no rule)
    overnightMinutes: timing?.overnightMinutes,
  };
}
