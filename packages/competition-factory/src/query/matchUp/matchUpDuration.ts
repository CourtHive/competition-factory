import { getUTCdateString, dateStringDaysChange } from '@Tools/dateTime';
import { validTimeString } from '@Tools/dateTimePatterns';
import { competitionNowMs } from '@Tools/clock';

// constants
import { START_TIME, STOP_TIME, RESUME_TIME, END_TIME, END_DATE, SCHEDULED_DATE } from '@Constants/timeItemConstants';
import { MISSING_MATCHUP, MISSING_TIME_ITEMS } from '@Constants/errorConditionConstants';

import type { MatchUp, TimeItem } from '@Types/tournamentTypes';

type Elapsed = { milliseconds: number; lastType?: string; lastValue?: TimeItem['itemValue'] };

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function daysBetween(fromDate: string, toDate: string) {
  return Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / MS_PER_DAY);
}

export function matchUpDuration({ matchUp }: { matchUp?: Pick<MatchUp, 'schedule' | 'timeItems'> }) {
  if (!matchUp) return { error: MISSING_MATCHUP };
  if (!matchUp.timeItems) return { error: MISSING_TIME_ITEMS };

  // scheduledDate/endDate may be stored first-class (NATIVE writeMode) or as timeItems (legacy)
  const firstClass = matchUp.schedule ?? {};
  const scheduledDate =
    firstClass.scheduledDate ?? matchUp.timeItems.find((timeItem) => timeItem?.itemType === SCHEDULED_DATE)?.itemValue;
  const endDate =
    firstClass.endDate ?? matchUp.timeItems.find((timeItem) => timeItem?.itemType === END_DATE)?.itemValue;

  // Bare HH:MM time items are anchored to a single reference day. When a sparse
  // END_DATE marks a match that crossed midnight, the END_TIME item is anchored
  // that many calendar days later so the series sorts and the duration computes
  // correctly. Absent END_DATE, all items share the reference day (unchanged).
  // Use the same competition instant for the reference day and the live interval,
  // even when record timestamps are configured on a different clock.
  const competitionTime = competitionNowMs();
  const refDate = getUTCdateString(new Date(competitionTime));
  // TODO(B10): After a midnight pause, bare resume times sort before the start and undercount play.
  const endOffsetDays = endDate && scheduledDate ? daysBetween(scheduledDate as string, endDate as string) : 0;
  const endRefDate = endOffsetDays ? dateStringDaysChange(refDate, endOffsetDays) : refDate;
  const timeDate = (value: TimeItem['itemValue'], itemType: TimeItem['itemType']) => {
    // TODO(B10): An invalid recorded start returns NaN milliseconds and NaN:NaN:NaN.
    if (!validTimeString.test(value as string)) return new Date(value as string);
    const dateString = itemType === END_TIME ? endRefDate : refDate;
    return new Date(`${dateString}T${value}`);
  };

  const relevantTimeItems = matchUp.timeItems
    .filter((timeItem) => [START_TIME, STOP_TIME, RESUME_TIME, END_TIME].includes(timeItem?.itemType as string))
    .sort((a, b) => timeDate(a.itemValue, a.itemType).getTime() - timeDate(b.itemValue, b.itemType).getTime());

  const elapsed = relevantTimeItems.reduce<Elapsed>(
    (elapsed, timeItem) => {
      let milliseconds;
      const itemTypeComponents = timeItem?.itemType?.split('.');
      const timeType = timeItem?.itemType?.startsWith('SCHEDULE.TIME') && itemTypeComponents![2];
      const scheduleType = `SCHEDULE.TIME.${timeType}`;
      switch (scheduleType) {
        case START_TIME:
          milliseconds = 0;
          break;
        case END_TIME:
          if (elapsed.lastValue && [START_TIME, RESUME_TIME].includes(elapsed.lastType!)) {
            const interval =
              timeDate(timeItem.itemValue, timeItem.itemType).getTime() -
              timeDate(elapsed.lastValue, elapsed.lastType).getTime();
            milliseconds = elapsed.milliseconds + interval;
          } else {
            milliseconds = elapsed.milliseconds;
          }
          break;
        case STOP_TIME:
          if ([START_TIME, RESUME_TIME].includes(elapsed.lastType!)) {
            const interval =
              timeDate(timeItem.itemValue, timeItem.itemType).getTime() -
              timeDate(elapsed.lastValue, elapsed.lastType).getTime();
            milliseconds = elapsed.milliseconds + interval;
          } else {
            milliseconds = elapsed.milliseconds;
          }
          break;
        default:
          milliseconds = elapsed.milliseconds;
          break;
      }
      return {
        milliseconds,
        lastType: scheduleType,
        lastValue: timeItem.itemValue,
      };
    },
    { milliseconds: 0, lastType: undefined, lastValue: undefined },
  );

  if ([START_TIME, RESUME_TIME].includes(elapsed.lastType!)) {
    const interval = competitionTime - timeDate(elapsed.lastValue, elapsed.lastType).getTime();
    elapsed.milliseconds += interval;
  }

  return {
    milliseconds: elapsed.milliseconds,
    time: msToTime(elapsed.milliseconds),
    relevantTimeItems,
  };
}

/**
 * `[-]HH:MM:SS`, with as many hour digits as the duration needs. A live interval read against the competition day can
 * be negative (a bare start later in the day than now): the sign is printed once, ahead of the hours.
 */
function msToTime(milliseconds: number) {
  const sign = milliseconds < 0 ? '-' : '';
  const totalSeconds = Math.trunc(Math.abs(milliseconds) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hours = Math.trunc(totalSeconds / 3600);
  const minutes = Math.trunc((totalSeconds % 3600) / 60);
  return `${sign}${pad(hours)}:${pad(minutes)}:${pad(totalSeconds % 60)}`;
}
