import { LUCKY_DRAW, ADAPTIVE } from '@Constants/drawDefinitionConstants';

// constants and types
import type { PositionAssignment } from '@Types/tournamentTypes';

const LUCKY_BASED_DRAW_TYPES = new Set([LUCKY_DRAW, ADAPTIVE]);

export function isLuckyBasedDraw(drawType?: string): boolean {
  return !!drawType && LUCKY_BASED_DRAW_TYPES.has(drawType);
}

type LuckyDrawByeLimitArgs = {
  positionAssignments?: Pick<PositionAssignment, 'drawPosition' | 'bye'>[];
  drawType?: string;
  drawPosition?: number;
};

/**
 * A lucky-based draw holds at most one BYE. True when a BYE placed at `drawPosition` would be a second one: the draw
 * is lucky-based and a seat other than `drawPosition` already holds a BYE. The single rule behind
 * `LUCKY_DRAW_BYE_LIMIT`: the writers refuse what it reports, and `positionActions` does not offer it.
 */
export function luckyDrawByeLimitReached({
  positionAssignments,
  drawType,
  drawPosition,
}: LuckyDrawByeLimitArgs): boolean {
  if (!isLuckyBasedDraw(drawType)) return false;
  return !!positionAssignments?.some((assignment) => assignment.bye && assignment.drawPosition !== drawPosition);
}
