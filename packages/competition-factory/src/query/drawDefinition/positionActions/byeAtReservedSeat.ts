import { reservedSeatRefusal } from '@Query/drawDefinition/positionActionRefusal';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';

// constants and types
import type { DrawDefinition } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUpsMap } from '@Types/factoryTypes';

/**
 * Whether a BYE at `drawPosition` takes a seat a matchUp not yet decided still owes, where the writer refuses it
 * (`reservedSeatRefusal`, CONTRADICTORY_POSITION_ACTION). The question is the writer's own, asked as each BYE offer is
 * sent: at an empty seat as `assignDrawPositionBye` asks it, and at an occupied seat as `removeDrawPositionAssignment`
 * with `replaceWithBye` asks it (`vacating`). Under a policy that enables every structure, a fresh PAGE_PLAYOFF offered
 * a BYE at the Qualifier 2 and Final seats its links owe, and the offer was refused. Found by randomized testing.
 */
export function byeAtReservedSeat({
  inContextDrawMatchUps,
  drawDefinition,
  drawPosition,
  matchUpsMap,
  structureId,
  vacating,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  drawPosition: number;
  structureId: string;
  vacating: boolean;
}): boolean {
  return !!reservedSeatRefusal({
    inContextDrawMatchUps: () =>
      inContextDrawMatchUps ?? getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [],
    stack: 'positionActions',
    placing: 'BYE',
    drawDefinition,
    drawPosition,
    structureId,
    vacating,
  });
}
