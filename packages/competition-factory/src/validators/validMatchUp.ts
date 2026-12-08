import { isConvertableInteger } from '@Tools/math';
import { isObject } from '@Tools/objects';

export function validMatchUp(matchUp: unknown): boolean;
// eslint-disable-next-line no-redeclare -- overload implementation
export function validMatchUp(matchUp: unknown) {
  if (!isObject(matchUp)) return false;
  const { matchUpId, drawPositions } = matchUp as { matchUpId?: unknown; drawPositions?: unknown };
  const validMatchUpId = typeof matchUpId === 'string';
  const validDrawPositions =
    !drawPositions ||
    (Array.isArray(drawPositions) &&
      drawPositions.length <= 2 &&
      drawPositions.every((dp) => isConvertableInteger(dp) || dp === undefined || dp === null));

  return validMatchUpId && validDrawPositions;
}

export function validMatchUps(matchUps: unknown): boolean {
  if (!Array.isArray(matchUps)) return false;
  return matchUps.every(validMatchUp);
}
