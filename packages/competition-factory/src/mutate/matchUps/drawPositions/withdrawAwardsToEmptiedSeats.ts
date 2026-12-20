import { withdrawByeSeats } from '@Mutate/matchUps/matchUpStatus/withdrawByeSeats';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { storedSideReceipts } from '@Query/matchUps/structuralIndex';
import { withdrawPendingCarrier } from './withdrawPendingCarrier';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { clearDrawPosition } from './positionClear';
import { awardStands } from './awardStands';
import { isExit } from '@Validators/isExit';

// types
import type { DrawDefinition, Event, MatchUp, PositionAssignment, Tournament } from '@Types/tournamentTypes';
import type { removeDirectedLoser } from './removeDirectedLoser';
import type { MatchUpsMap } from '@Types/factoryTypes';

/**
 * A position assigned by a link can stay in the draw when its participant leaves. Reopen
 * any exit awarded to the vacated seat. The exit and its origin still stand.
 *
 * Direct winner and loser withdrawals also take back the carrier a decided exit sent
 * over its loser link. Do that after all affected awards have been withdrawn.
 */
export function withdrawAwardsToEmptiedSeats({
  clearedDrawPositions,
  positionAssignments,
  removeLoser,
  tournamentRecord,
  drawDefinition,
  matchUpsMap,
  structureId,
  event,
}: {
  positionAssignments: PositionAssignment[];
  clearedDrawPositions: number[];
  removeLoser?: typeof removeDirectedLoser;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  structureId: string;
  event?: Event;
}): void {
  const withdrawn: MatchUp[] = [];
  const resolvedMap = matchUpsMap ?? getMatchUpsMap({ drawDefinition });
  for (const matchUp of resolvedMap?.mappedMatchUps?.[structureId]?.matchUps ?? []) {
    const { winningSide, matchUpStatus } = matchUp;
    if (!winningSide || !matchUpStatus || !isExit(matchUpStatus)) continue;
    const seat = getSideDrawPosition({
      matchUp: { ...matchUp, sides: undefined },
      sideNumber: winningSide,
      drawDefinition,
      structureId,
    });
    if (!seat || !clearedDrawPositions.includes(seat)) continue;
    const stands = awardStands({
      rederived: { matchUpStatus, winningSide },
      retained: storedSideReceipts(matchUp, structureId, drawDefinition),
      targetMatchUp: matchUp,
      positionAssignments,
      drawDefinition,
      structureId,
    });
    if (stands) continue;
    delete matchUp.winningSide;
    withdrawn.push(matchUp);
    // ...and so does the BYE the award sent over its loser link for a loser who is nobody: a pending exit sends
    // nothing there (census A1 wave 4, COMPASS 32/27 21081040: `anUndoneAwardTakesBackItsLoserSeatBye`)
    if (resolvedMap)
      withdrawByeSeats({
        clearDrawPosition,
        claimantMatchUpId: matchUp.matchUpId,
        tournamentRecord,
        drawDefinition,
        matchUpsMap: resolvedMap,
        event,
      });
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      context: 'withdrawAwardsToEmptiedSeats',
      eventId: event?.eventId,
      drawDefinition,
      matchUp,
      event,
    });
  }
  if (removeLoser && resolvedMap) {
    for (const matchUp of withdrawn) {
      withdrawPendingCarrier({
        removeLoser,
        matchUpsMap: resolvedMap,
        tournamentRecord,
        drawDefinition,
        matchUp,
        event,
      });
    }
  }
}
