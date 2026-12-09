import { generateRange } from '@Tools/arrays';
import { UUID } from '@Tools/UUID';

type CourtGeneratorArgs = {
  startTime?: string;
  endTime?: string;
  count?: number;
  date?: string;
};

/**
 * `count` courts open from `startTime` to `endTime` on `date`. Each has an id of its own: a booking that names no
 * court is placed on a court by its id, so a court without one could never take it.
 */
export function courtGenerator(params?: CourtGeneratorArgs) {
  const { startTime = '8:00', endTime = '20:30', count = 10, date } = params ?? {};
  return generateRange(0, count).map(() => ({
    courtId: UUID(),
    dateAvailability: [{ date, startTime, endTime }],
  }));
}
