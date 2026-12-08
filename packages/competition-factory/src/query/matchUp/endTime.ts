import { playTimeValue } from '@Query/matchUp/playTimeValue';

// constants and types
import { END_TIME } from '@Constants/timeItemConstants';
import type { TimeItem } from '@Types/tournamentTypes';

// the first-class time is read whatever it holds: only a string, a number or a Date is a time
type PlayTimeSource = { matchUp?: { schedule?: { endTime?: unknown }; timeItems?: TimeItem[] } };

/**
 * A matchUp's end of play: a first-class `schedule.endTime`, else the latest END_TIME timeItem, the last of those with
 * the same stamp, as every other schedule attribute reads its timeItems.
 */
export function matchUpEndTime({ matchUp }: PlayTimeSource) {
  const firstClass = matchUp?.schedule?.endTime;
  if (firstClass !== undefined && firstClass !== null && firstClass !== '')
    return { endTime: playTimeValue(firstClass) };
  const timeItems = matchUp?.timeItems ?? [];
  const getTimeStamp = (item: TimeItem) => (!item.createdAt ? 0 : new Date(item.createdAt).getTime());
  const endTimeItem = timeItems.reduce((endTimeItem: TimeItem | undefined, timeItem: TimeItem) => {
    const endTimeCandidate = timeItem.itemType === END_TIME && timeItem;
    const laterOrSame =
      endTimeCandidate && (!endTimeItem || getTimeStamp(endTimeCandidate) >= getTimeStamp(endTimeItem));
    return laterOrSame ? endTimeCandidate : endTimeItem;
  }, undefined);

  // the schedule declares a string: a numeric or Date value is given in that form, anything else is not a time
  const endTime = playTimeValue(endTimeItem?.itemValue);

  return { endTime };
}
