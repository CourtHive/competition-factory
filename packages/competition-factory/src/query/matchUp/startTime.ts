import { playTimeValue } from '@Query/matchUp/playTimeValue';

// constants and types
import { START_TIME } from '@Constants/timeItemConstants';
import type { TimeItem } from '@Types/tournamentTypes';

// the first-class time is read whatever it holds: only a string, a number or a Date is a time
type PlayTimeSource = { matchUp?: { schedule?: { startTime?: unknown }; timeItems?: TimeItem[] } };

/**
 * A matchUp's start of play: a first-class `schedule.startTime`, else the earliest START_TIME timeItem. It reads as
 * `matchUpEndTime` does, so a schedule carrying both first-class times yields both.
 */
export function matchUpStartTime({ matchUp }: PlayTimeSource) {
  const firstClass = matchUp?.schedule?.startTime;
  if (firstClass !== undefined && firstClass !== null && firstClass !== '') {
    return { startTime: playTimeValue(firstClass) };
  }
  const timeItems = matchUp?.timeItems ?? [];
  const getTimeStamp = (item: TimeItem) => (!item.createdAt ? 0 : new Date(item.createdAt).getTime());
  const startTimeItem = timeItems.reduce((startTimeItem: TimeItem | undefined, timeItem: TimeItem) => {
    const startTimeCandidate = timeItem.itemType === START_TIME && timeItem;
    const earlierStartTimeItem =
      startTimeCandidate && (!startTimeItem || getTimeStamp(startTimeCandidate) < getTimeStamp(startTimeItem));
    return earlierStartTimeItem ? startTimeCandidate : startTimeItem;
  }, undefined);

  // the schedule declares a string: a numeric or Date value is given in that form, anything else is not a time
  const startTime = playTimeValue(startTimeItem?.itemValue);

  return { startTime };
}
