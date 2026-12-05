import { START_TIME } from '@Constants/timeItemConstants';
import type { TimeItem } from '@Types/tournamentTypes';

export function matchUpStartTime({ matchUp }) {
  // TODO(B10): A schedule with first-class start and end times yields only the end time from the paired queries.
  const timeItems = matchUp?.timeItems ?? [];
  const getTimeStamp = (item: TimeItem) => (!item.createdAt ? 0 : new Date(item.createdAt).getTime());
  const startTimeItem = timeItems.reduce((startTimeItem: TimeItem | undefined, timeItem: TimeItem) => {
    const startTimeCandidate = timeItem.itemType === START_TIME && timeItem;
    const earlierStartTimeItem =
      startTimeCandidate && (!startTimeItem || getTimeStamp(startTimeCandidate) < getTimeStamp(startTimeItem));
    return earlierStartTimeItem ? startTimeCandidate : startTimeItem;
  }, undefined);

  // TODO(B10): A non-string time item reaches the schedule details field declared as a string.
  const startTime = startTimeItem?.itemValue;

  return { startTime };
}
