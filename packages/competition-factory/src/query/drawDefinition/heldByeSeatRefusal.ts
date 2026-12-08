import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import { DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { DrawDefinition } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

/**
 * A WRITE THAT CLEARS OR REPLACES A BYE WHOSE OPPONENT HAS PLAYED ON IS REFUSED.
 *
 * Asked of each of `drawPositions` before anything is written, by every direct write that would empty a BYE seat: a
 * participant, a qualifier, an alternate or a lucky loser placed there, its removal, a swap moving the BYE, and a batch
 * of assignments. A seat whose BYE's opponent has a result since the BYE (`heldByeDrawPositions`) is refused with
 * DRAW_POSITION_ACTIVE: clearing it un-decided that result. Before any such result the BYE is replaced as before.
 *
 * The cascades a result change sets off are not asked: they clear a BYE seat to repair what the change undid
 * (`positionClear`).
 */
export function heldByeSeatRefusal({
  heldByeDrawPositions,
  drawDefinition,
  drawPositions,
  structureId,
  stack,
}: {
  /** the structure's `heldByeDrawPositions`, when the caller already holds them */
  heldByeDrawPositions?: number[];
  drawDefinition?: DrawDefinition;
  drawPositions: (number | undefined)[];
  structureId?: string;
  stack: string;
}): ResultType | undefined {
  if (!drawDefinition || !structureId || !drawPositions.some(Boolean)) return undefined;
  const held: number[] =
    heldByeDrawPositions ??
    getStructureDrawPositionProfiles({ drawDefinition, structureId }).heldByeDrawPositions ??
    [];
  const drawPosition = drawPositions.find((position) => position && held.includes(position));
  if (!drawPosition) return undefined;
  return decorateResult({
    info: "the BYE's opponent has a result since the BYE",
    result: { error: DRAW_POSITION_ACTIVE },
    context: { drawPosition },
    stack,
  });
}
