import type { MatchUpSchedule } from '@Types/tournamentTypes';

/**
 * Delete attributes of a matchUp's `schedule`, and the schedule itself once it holds none, as `clearMatchUpSchedule`
 * does: a withdrawn time or a cleared placement leaves no empty `schedule: {}` behind.
 */
export function deleteScheduleAttributes(
  matchUp: { schedule?: MatchUpSchedule },
  ...attributes: (keyof MatchUpSchedule)[]
): void {
  const schedule = matchUp.schedule;
  if (!schedule) return;
  for (const attribute of attributes) delete schedule[attribute];
  if (!Object.keys(schedule).length) delete matchUp.schedule;
}
