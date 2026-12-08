import type { HydratedMatchUpSchedule } from '@Types/tournamentTypes';

export const hasSchedule = ({
  scheduleAttributes = ['scheduledDate', 'scheduledTime'],
  schedule = {},
}: {
  scheduleAttributes?: string[];
  schedule?: HydratedMatchUpSchedule;
}) => {
  // a key is present when it holds a value: an explicit 0 (a courtOrder of 0) counts; null, undefined and '' do not
  const matchUpScheduleKeys = Object.keys(schedule)
    .filter((key) => scheduleAttributes.includes(key))
    .filter((key) => {
      const value = schedule[key as keyof HydratedMatchUpSchedule];
      return value != null && value !== '';
    });
  return !!matchUpScheduleKeys.length;
};
