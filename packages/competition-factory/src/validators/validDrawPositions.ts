import { pushGlobalLog } from '@Functions/global/globalLog';
import { getDevContext } from '@Global/state/globalState';

// constants
import { MISSING_MATCHUPS } from '@Constants/errorConditionConstants';

type DrawPositionArgs = { matchUps?: { drawPositions?: unknown }[] | null };

export function validDrawPositions({ matchUps }: DrawPositionArgs) {
  if (!matchUps) return { error: MISSING_MATCHUPS };
  const drawPositions = matchUps.map((matchUp) => matchUp.drawPositions).flat();

  if (getDevContext()) {
    matchUps.forEach((matchUp) => {
      if (!Array.isArray(matchUp.drawPositions)) {
        pushGlobalLog({ method: 'validDrawPositions', issue: 'drawPositions is not an array', matchUp });
        return;
      }
      matchUp.drawPositions?.forEach((drawPosition) => {
        if (!validDrawPosition(drawPosition)) {
          pushGlobalLog({ method: 'validDrawPositions', issue: 'invalid drawPosition', matchUp });
        }
      });
    });
  }

  const allPositionsValid = drawPositions?.every(validDrawPosition);

  const matchUpDrawPositionsNotArray = matchUps.find((matchUp) => !Array.isArray(matchUp.drawPositions));

  return allPositionsValid && !matchUpDrawPositionsNotArray;
}

// an empty slot may be stored as null or undefined; validMatchUp accepts both, and so does this
function validDrawPosition(drawPosition: unknown) {
  return drawPosition == null || !Number.isNaN(Number(drawPosition));
}
