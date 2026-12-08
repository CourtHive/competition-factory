import { swapByeBesideByeRefusal } from '@Query/drawDefinition/positionActions/byeBesideByeAcrossWinnerLink';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { heldByeSeatRefusal } from '@Query/drawDefinition/heldByeSeatRefusal';
import {
  arrivedParticipantRefusal,
  swapOfReservedSeatRefusal,
  swapRefusal,
} from '@Query/drawDefinition/positionActionRefusal';

// constants and types
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ResultType } from '@Types/factoryTypes';

const stack = 'swapDrawPositionAssignments';

/**
 * EVERY REFUSAL A SWAP OF TWO SEATS MEETS BEFORE IT WRITES, IN THE ORDER IT MEETS THEM.
 *
 * Asked by `swapDrawPositionAssignments` before any write, and by `positionActions` of each seat it would offer for
 * SWAP, so that an offered swap submitted unchanged is not refused:
 * 1. `swapRefusal`: the swap would relabel a result reaching outside the structure, or leave one on an empty seat;
 * 2. `heldByeSeatRefusal`: a BYE whose opponent has played on from it would move to a seat that holds no BYE;
 * 3. `swapByeBesideByeRefusal`: a BYE would arrive beside a BYE whose matchUp's winner crosses a WINNER link;
 * 4. outside a first-stage MAIN or QUALIFYING structure the swap disables both seats' links, so it is refused when a
 *    seat holds a participant who arrived there from a result that still stands (`arrivedParticipantRefusal`), or a
 *    matchUp not yet decided still owes either seat (`swapOfReservedSeatRefusal`).
 *
 * `inContextDrawMatchUps` is read only by a check that needs it. `noResultToContradict` skips `swapRefusal` for a
 * caller that already knows the structure has no result and places nothing across a link out of it.
 * `heldByeDrawPositions` spares a caller that already holds them the work of finding them again.
 */
export function swapPositionRefusal({
  inContextDrawMatchUps,
  heldByeDrawPositions,
  noResultToContradict,
  drawDefinition,
  drawPositions,
  structure,
}: {
  inContextDrawMatchUps: () => HydratedMatchUp[];
  heldByeDrawPositions?: number[];
  noResultToContradict?: boolean;
  drawDefinition: DrawDefinition;
  drawPositions: number[];
  structure: Structure;
}): ResultType | undefined {
  const contradiction =
    !noResultToContradict &&
    swapRefusal({ inContextDrawMatchUps: inContextDrawMatchUps(), drawDefinition, drawPositions, structure });
  if (contradiction) return contradiction;

  // asked after `swapRefusal`, whose refusal names the results to clear first where it reads the swap as a contradiction
  const seats = (positionAssignmentsOf(structure) ?? []).filter((seat) => drawPositions.includes(seat.drawPosition));
  const movingByes = seats.filter((seat) => seat.bye).map((seat) => seat.drawPosition);
  const held =
    movingByes.length === 1 &&
    heldByeSeatRefusal({
      structureId: structure.structureId,
      drawPositions: movingByes,
      heldByeDrawPositions,
      drawDefinition,
      stack,
    });
  if (held) return held;

  const besideBye = swapByeBesideByeRefusal({ drawDefinition, drawPositions, structure, stack });
  if (besideBye) return besideBye;

  const disablesLinks = !([MAIN, QUALIFYING].includes(structure.stage as string) && structure.stageSequence === 1);
  if (!disablesLinks) return undefined;
  return (
    arrivedParticipantRefusal({ inContextDrawMatchUps, drawDefinition, drawPositions, structure, stack }) ??
    swapOfReservedSeatRefusal({ inContextDrawMatchUps, drawDefinition, drawPositions, structure })
  );
}
