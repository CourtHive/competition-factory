import { getProfileRoundKey } from './schedulingUtils';
import { extractDate } from '@Tools/dateTime';

// types
import type { ScheduleProfileDate } from '@Types/tournamentTypes';

export function getUpdatedSchedulingProfile({
  schedulingProfile,
  venueIds,
  eventIds,
  drawIds,
}: {
  schedulingProfile: (ScheduleProfileDate & { scheduledDate?: string })[];
  venueIds?: readonly string[];
  eventIds?: readonly (string | undefined)[];
  drawIds?: readonly (string | undefined)[];
}) {
  const issues: string[] = [];
  const updatedSchedulingProfile = schedulingProfile
    ?.map((dateSchedulingProfile) => {
      const date = extractDate(dateSchedulingProfile?.scheduleDate);
      if (!date) {
        // TODO(B10): The diagnostic reads scheduledDate and loses the invalid scheduleDate.
        issues.push(`Invalid date: ${dateSchedulingProfile?.scheduledDate}`);
        return undefined;
      }

      const venues = (dateSchedulingProfile?.venues ?? [])
        .map((venue) => {
          const { rounds, venueId } = venue;
          const venueExists = venueIds?.includes(venueId);
          if (!venueExists) {
            issues.push(`Missing venueId: ${venueId}`);
            return undefined;
          }

          // TODO(B10): An imported profile venue without its optional rounds array throws here.
          const filteredRounds = rounds!.filter((round) => {
            const validEventIdAndDrawId = eventIds!.includes(round.eventId) && drawIds!.includes(round.drawId);
            if (!validEventIdAndDrawId) issues.push(`Invalid eventId: ${round.eventId} or drawId: ${round.drawId}`);
            return validEventIdAndDrawId;
          });

          if (!filteredRounds.length) return undefined;

          return { venueId, rounds: filteredRounds };
        })
        .filter(Boolean);

      return venues.length && date && { ...dateSchedulingProfile, venues };
    })
    .filter(Boolean) as ScheduleProfileDate[];

  const modifications = issues.length;
  return { updatedSchedulingProfile, modifications, issues };
}

// a round (or round segment) profiled at more than one venue on the same date would be scheduled once per venue
export function getMultipleVenueRoundIssues({
  schedulingProfile,
}: {
  schedulingProfile?: ScheduleProfileDate[];
}): string[] {
  const issues: string[] = [];
  for (const dateSchedulingProfile of schedulingProfile ?? []) {
    const date = extractDate(dateSchedulingProfile?.scheduleDate);
    const roundVenueIds: { [key: string]: string[] } = {};
    for (const { venueId, rounds } of dateSchedulingProfile?.venues ?? []) {
      for (const round of rounds ?? []) {
        const key = getProfileRoundKey(round);
        if (!roundVenueIds[key]) roundVenueIds[key] = [];
        if (!roundVenueIds[key].includes(venueId)) roundVenueIds[key].push(venueId);
      }
    }
    for (const [key, venueIds] of Object.entries(roundVenueIds)) {
      if (venueIds.length > 1) issues.push(`Round at multiple venues on ${date}: ${key} (${venueIds.join(', ')})`);
    }
  }
  return issues;
}
