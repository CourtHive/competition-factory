import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';

// constants
import { MISSING_POSITION_ASSIGNMENTS, NOT_FOUND } from '@Constants/errorConditionConstants';
import type { PositionAssignment, TallyResult } from '@Types/tournamentTypes';
import { TALLY } from '@Constants/extensionConstants';

type GetTallyArgs = {
  positionAssignment?: PositionAssignment;
};

/**
 * Mode-agnostic read of the round-robin tally on a PositionAssignment.
 *
 * In NATIVE write mode (5.0.0 default) the tally lives on
 * `positionAssignment.tally`. In LEGACY mode it lives on
 * `positionAssignment.extensions[{name: 'tally'}].value`. Callers should
 * never branch on mode — use this helper.
 */
export function getTally({ positionAssignment }: GetTallyArgs) {
  if (!positionAssignment) return { error: MISSING_POSITION_ASSIGNMENTS };

  const tally: TallyResult | undefined = firstClassOrExtension({
    element: positionAssignment,
    attribute: 'tally',
    name: TALLY,
  });
  if (tally === undefined) return { error: NOT_FOUND };

  return { tally };
}
