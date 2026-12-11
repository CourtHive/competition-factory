import { deleteScheduleAttributes } from '@Mutate/matchUps/schedule/deleteScheduleAttributes';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { decorateResult } from '@Functions/global/decorateResult';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';

// constants and types
import { INVALID_VALUES, MATCHUP_NOT_FOUND, MISSING_MATCHUP_ID } from '@Constants/errorConditionConstants';
import { AddScheduleAttributeArgs, ResultType } from '@Types/factoryTypes';
import { DrawDefinition, Event, MatchUp } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';

export const TIME_ORDER_INVALID = 'timeOrder must be a non-negative integer, or null to remove it';

/**
 * `schedule.timeOrder` orders the matchUps that share one scheduled date and time (a time block): a non-negative
 * integer, lowest first. Ties are allowed and keep the order the matchUps would otherwise have. `null` removes it.
 * A numeric string, a negative or fractional number, NaN and Infinity are refused, never converted.
 */
export function validTimeOrder(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
}

/**
 * Set or remove `matchUp.schedule.timeOrder`, the matchUp's place within its time block.
 *
 * Distinct from `courtOrder`, which is the matchUp's row on a court grid and is read by the grid conflict checks:
 * `timeOrder` places nothing on a court and conflicts with nothing. It is a first-class attribute with no legacy
 * timeItem mirror. The write that changes a matchUp's `scheduledDate` or `scheduledTime` removes it (the block it
 * ordered the matchUp within is no longer the matchUp's), unless that same `addMatchUpScheduleItems` call gives a new
 * one, which is written after the time and wins.
 */
export function addMatchUpTimeOrder({
  tournamentRecord,
  drawDefinition,
  workingMatchUp,
  disableNotice,
  matchUpId,
  timeOrder,
  event,
}: AddScheduleAttributeArgs & { timeOrder?: number | null }): ResultType {
  const stack = 'addMatchUpTimeOrder';
  if (!matchUpId) return decorateResult({ result: { error: MISSING_MATCHUP_ID }, stack });
  if (timeOrder !== undefined && !validTimeOrder(timeOrder))
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: TIME_ORDER_INVALID,
      context: { timeOrder },
      stack,
    });

  const matchUp = scheduleWriteTarget({ workingMatchUp, drawDefinition, event, matchUpId });
  if (!matchUp) return decorateResult({ result: { error: MATCHUP_NOT_FOUND }, stack });

  if (timeOrder === undefined || timeOrder === null) {
    deleteScheduleAttributes(matchUp, 'timeOrder');
  } else {
    matchUp.schedule ??= {};
    matchUp.schedule.timeOrder = timeOrder;
  }

  if (!disableNotice) {
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
      context: stack,
      drawDefinition,
      matchUp,
      event,
    });
  }

  return { ...SUCCESS };
}

/** The matchUp a schedule writer writes: a schedule plan's working copy, else the draw's stored matchUp. */
export function scheduleWriteTarget({
  workingMatchUp,
  drawDefinition,
  matchUpId,
  event,
}: {
  workingMatchUp?: MatchUp;
  drawDefinition: DrawDefinition;
  matchUpId: string;
  event?: Event;
}): MatchUp | undefined {
  return workingMatchUp ?? findDrawMatchUp({ drawDefinition, event, matchUpId }).matchUp;
}

/**
 * Remove a matchUp's `timeOrder` when its scheduled date or time has changed: the order was within a block the
 * matchUp has left. Called by the date and time writers after their write, in the same write.
 */
export function retireTimeOrder({ matchUp, changed }: { matchUp?: MatchUp; changed: boolean }): void {
  if (changed && matchUp?.schedule?.timeOrder !== undefined) deleteScheduleAttributes(matchUp, 'timeOrder');
}
