import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { positionTargets } from './positionTargets';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import { ABANDONED, BYE, CANCELLED } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/matchUpTypes';
import type { DrawDefinition, PositionAssignment } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

// A position can be numbered before the loser destined for it is known.
// A vacant position alone cannot take a walkover. Follow the feeder to
// the precise seat, since different rounds may send losers to this match.
export function exitToAwaitedLoser({
  inContextDrawMatchUps,
  drawDefinition,
  inContextMatchUp,
  winningSide,
  positionAssignments,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  inContextMatchUp?: HydratedMatchUp;
  winningSide?: number;
  positionAssignments?: PositionAssignment[];
}): boolean {
  if (isMatchUpEventType(TEAM)(inContextMatchUp?.matchUpType) || inContextMatchUp?.matchUpTieId) return false;
  const side = inContextMatchUp?.sides?.find((s) => s.sideNumber === winningSide);
  if (!inContextMatchUp || !side?.drawPosition || side.participantId || side.bye) return false;
  const seat = positionAssignments?.find((a) => a.drawPosition === side.drawPosition);
  if (!seat || seat.bye || seat.participantId) return false;
  return !!inContextDrawMatchUps?.some((source) => {
    if (source.loserMatchUpId !== inContextMatchUp.matchUpId || source.winningSide || source.matchUpTieId) return false;
    const status = source.matchUpStatus;
    if (status === BYE || status === ABANDONED || status === CANCELLED || isDoubleExit(status)) return false;
    const targets = positionTargets({
      drawDefinition,
      inContextDrawMatchUps,
      inContextMatchUp: source,
      matchUpId: source.matchUpId,
      asReferences: true,
    });
    return (
      !!targets?.targetLinks?.loserTargetLink &&
      targets.targetMatchUps?.loserMatchUp?.matchUpId === inContextMatchUp.matchUpId &&
      targets.targetMatchUps.loserTargetDrawPosition === side.drawPosition
    );
  });
}
