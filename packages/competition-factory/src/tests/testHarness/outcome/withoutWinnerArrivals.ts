import * as placement from '@Mutate/matchUps/outcome/plan/directionOps';
import { vi } from 'vitest';

/** A control that withholds a specific award planner must also withhold the
 * general arrival resolver. Otherwise both arms can execute a native plan. */
export function withoutWinnerArrivals<T>(play: () => T): T {
  const arrivals = vi.spyOn(placement, 'planWinnerArrivals').mockReturnValue(undefined);
  try {
    return play();
  } finally {
    arrivals.mockRestore();
  }
}
