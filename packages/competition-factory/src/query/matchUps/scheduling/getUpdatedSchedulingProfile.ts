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
  schedulingProfile: ScheduleProfileDate[];
  venueIds?: readonly string[];
  eventIds?: readonly (string | undefined)[];
  drawIds?: readonly (string | undefined)[];
}) {
  const issues: string[] = [];
  const updatedSchedulingProfile = schedulingProfile
    ?.map((dateSchedulingProfile) => {
      const date = extractDate(dateSchedulingProfile?.scheduleDate);
      if (!date) {
        // the issue names the stored value that failed to read as a date
        issues.push(`Invalid date: ${dateSchedulingProfile?.scheduleDate}`);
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

          // a venue without rounds (an imported record's) profiles nothing, as an empty rounds array does
          const filteredRounds = (rounds ?? []).filter((round) => {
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
