import { END_TIME } from '@Constants/timeItemConstants';
import type { TimeItem } from '@Types/tournamentTypes';

/**
 * A matchUp's end of play: a first-class `schedule.endTime`, else the latest END_TIME timeItem, the last of those with
 * the same stamp, as every other schedule attribute reads its timeItems.
 */
export function matchUpEndTime({ matchUp }) {
  const firstClass = matchUp?.schedule?.endTime;
  if (firstClass !== undefined && firstClass !== null && firstClass !== '') return { endTime: firstClass };
  const timeItems = matchUp?.timeItems ?? [];
  const getTimeStamp = (item: TimeItem) => (!item.createdAt ? 0 : new Date(item.createdAt).getTime());
  const endTimeItem = timeItems.reduce((endTimeItem: TimeItem | undefined, timeItem: TimeItem) => {
    const endTimeCandidate = timeItem.itemType === END_TIME && timeItem;
    const laterOrSame =
      endTimeCandidate && (!endTimeItem || getTimeStamp(endTimeCandidate) >= getTimeStamp(endTimeItem));
    return laterOrSame ? endTimeCandidate : endTimeItem;
  }, undefined);

  // TODO(B10): A non-string time item reaches the schedule details field declared as a string.
  const endTime = endTimeItem?.itemValue;

  return { endTime };
}
