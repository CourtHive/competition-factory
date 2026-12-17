import { removeLineUpSubstitutions } from '@Mutate/drawDefinitions/removeLineUpSubstitutions';
import type { LineUp } from '@Types/factoryTypes';

/**
 * The line-up an advancing team carries, and the side reckoned for it before the team is placed: side 2 of a feed round
 * (draw-positions rule 4), else by roundPosition. Past a feed round the reckoning can name the other side, so the
 * writers use the side the placed team holds (`getSeatedSideNumber`) and fall back to this where it is not seated.
 */
export function planWinnerLineUp(
  held: LineUp,
  sourcePosition: number | undefined,
  target: { roundPosition?: number; feedRound?: boolean },
) {
  // a source with no roundPosition is only asked of a feed round, where the side is 2 whatever the position
  const advancedByPosition =
    sourcePosition !== undefined &&
    ((sourcePosition === target.roundPosition && sourcePosition !== 1) ||
      Math.floor(sourcePosition / 2) === target.roundPosition);
  const sideNumber = target.feedRound || advancedByPosition ? 2 : 1;
  const lineUp = removeLineUpSubstitutions({ lineUp: held.filter((assignment) => assignment?.participantId) });
  return { sideNumber, lineUp };
}
