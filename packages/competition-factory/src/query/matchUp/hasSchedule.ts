import type { HydratedMatchUpSchedule } from '@Types/tournamentTypes';

export const hasSchedule = ({
  scheduleAttributes = ['scheduledDate', 'scheduledTime'],
  schedule = {},
}: {
  scheduleAttributes?: string[];
  schedule?: HydratedMatchUpSchedule;
}) => {
  const matchUpScheduleKeys = Object.keys(schedule)
    .filter((key) => scheduleAttributes.includes(key))
    .filter((key) => schedule[key as keyof HydratedMatchUpSchedule]);
  return !!matchUpScheduleKeys.length;
};
