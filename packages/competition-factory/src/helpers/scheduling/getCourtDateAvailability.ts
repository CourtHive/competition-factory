import { sameDay } from '@Tools/dateTime';

import type { Court } from '@Types/tournamentTypes';

export function getCourtDateAvailability({ court, date }: { court: Pick<Court, 'dateAvailability'>; date?: string }) {
  const targetDateAvailability =
    date && court.dateAvailability?.find((availability) => sameDay(availability.date, date));
  const defaultAvailability = court.dateAvailability?.find((availability) => !availability.date);

  return targetDateAvailability || defaultAvailability;
}
