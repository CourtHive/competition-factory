import { getUTCdateString, dateStringDaysChange } from '@Tools/dateTime';
import { validTimeString } from '@Tools/dateTimePatterns';
import { competitionNowMs } from '@Tools/clock';

// constants
import { START_TIME, STOP_TIME, RESUME_TIME, END_TIME, END_DATE, SCHEDULED_DATE } from '@Constants/timeItemConstants';
import { INVALID_TIME, MISSING_MATCHUP, NOT_FOUND } from '@Constants/errorConditionConstants';

import type { MatchUp, TimeItem } from '@Types/tournamentTypes';

type Elapsed = { milliseconds: number; lastType?: string; lastValue?: TimeItem['itemValue']; lastMs?: number };

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function daysBetween(fromDate: string, toDate: string) {
  return Math.round((new Date(toDate).getTime() - new Date(fromDate).getTime()) / MS_PER_DAY);
}

export function matchUpDuration({ matchUp }: { matchUp?: Pick<MatchUp, 'schedule' | 'timeItems'> }) {
  if (!matchUp) return { error: MISSING_MATCHUP };
  // a matchUp with nothing recorded yet has no duration to report, which is not an error (as getTimeItem's NOT_FOUND).
  // milliseconds and time stay undefined, so a hydrated schedule of an unplayed matchUp carries neither
  if (matchUp.timeItems == null) return { info: NOT_FOUND, relevantTimeItems: [] as TimeItem[] };

  // scheduledDate/endDate may be stored first-class (NATIVE writeMode) or as timeItems (legacy)
  const firstClass = matchUp.schedule ?? {};
  const scheduledDate =
    firstClass.scheduledDate ?? matchUp.timeItems.find((timeItem) => timeItem?.itemType === SCHEDULED_DATE)?.itemValue;
  const endDate =
    firstClass.endDate ?? matchUp.timeItems.find((timeItem) => timeItem?.itemType === END_DATE)?.itemValue;

  // Bare HH:MM time items are anchored to a single reference day. When a sparse
  // END_DATE marks a match that crossed midnight, the END_TIME item is anchored
  // that many calendar days later so the series sorts and the duration computes
  // correctly; other items crossing midnight are placed below.
  // Use the same competition instant for the reference day and the live interval,
  // even when record timestamps are configured on a different clock.
  const competitionTime = competitionNowMs();
  const refDate = getUTCdateString(new Date(competitionTime));
  const endOffsetDays = endDate && scheduledDate ? daysBetween(scheduledDate as string, endDate as string) : 0;
  const endRefDate = endOffsetDays ? dateStringDaysChange(refDate, endOffsetDays) : refDate;
  const nextRefDate = dateStringDaysChange(refDate, 1);

  const lifecycleItems = matchUp.timeItems.filter((timeItem) =>
    [START_TIME, STOP_TIME, RESUME_TIME, END_TIME].includes(timeItem?.itemType as string),
  );
  // A start is recorded before every stop, resume and end, so a bare stop, resume or end reading earlier in the day
  // than a bare start was recorded after midnight: it is read on the following day. A stated END_DATE places the end.
  const bareStart = lifecycleItems.find(
    (timeItem) => timeItem.itemType === START_TIME && validTimeString.test(timeItem.itemValue as string),
  )?.itemValue as string | undefined;
  const bareStartMs = bareStart === undefined ? undefined : new Date(`${refDate}T${bareStart}`).getTime();
  const instantOf = (value: TimeItem['itemValue'], itemType: TimeItem['itemType']) => {
    if (!validTimeString.test(value as string)) return new Date(value as string).getTime();
    if (itemType === END_TIME && endOffsetDays) return new Date(`${endRefDate}T${value}`).getTime();
    const sameDay = new Date(`${refDate}T${value}`).getTime();
    const afterMidnight = itemType !== START_TIME && bareStartMs !== undefined && sameDay < bareStartMs;
    return afterMidnight ? new Date(`${nextRefDate}T${value}`).getTime() : sameDay;
  };

  const timed = lifecycleItems.map((timeItem) => ({ timeItem, ms: instantOf(timeItem.itemValue, timeItem.itemType) }));
  // a recorded time that is no time is refused: a duration read from it would be NaN
  if (timed.some(({ ms }) => Number.isNaN(ms))) return { error: INVALID_TIME };
  timed.sort((a, b) => a.ms - b.ms);
  const instants = new Map(timed.map(({ timeItem, ms }) => [timeItem, ms]));
  const relevantTimeItems = timed.map(({ timeItem }) => timeItem);

  const elapsed = relevantTimeItems.reduce<Elapsed>(
    (elapsed, timeItem) => {
      const interval = () => (instants.get(timeItem) as number) - (elapsed.lastMs as number);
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
            milliseconds = elapsed.milliseconds + interval();
          } else {
            milliseconds = elapsed.milliseconds;
          }
          break;
        case STOP_TIME:
          if ([START_TIME, RESUME_TIME].includes(elapsed.lastType!)) {
            milliseconds = elapsed.milliseconds + interval();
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
        lastMs: instants.get(timeItem),
      };
    },
    { milliseconds: 0, lastType: undefined, lastValue: undefined, lastMs: undefined },
  );

  if ([START_TIME, RESUME_TIME].includes(elapsed.lastType!)) {
    const interval = competitionTime - (elapsed.lastMs as number);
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
