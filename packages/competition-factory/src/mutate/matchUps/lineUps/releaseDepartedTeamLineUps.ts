import { getDrawPositionSideNumber } from '@Query/matchUps/getDrawPositionSides';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';

// constants and types
import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';
import type { MatchUpsMap } from '@Types/factoryTypes';
import { TEAM } from '@Constants/matchUpTypes';

type ReleaseDepartedTeamLineUpsArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  /** the drawPositions whose team has just left the structure */
  drawPositions: number[];
  structureId: string;
  context: string;
  event?: Event;
};

/**
 * A TEAM'S LINEUP LEAVES WITH THE TEAM. When a team leaves a drawPosition of a structure (its assignment emptied: a
 * loser seat taken back when the result that sent it there is cleared or changed), every dual of that structure still
 * holding the position loses the lineUp stored on its side. That is the seat's own dual and each dual beyond it the team
 * reached past a BYE, where the position stays (a BYE advancement is positioning, not a result:
 * `releaseAdvancedDrawPosition`). Left there, the dual's lines went on naming the team's players with no team in the
 * seat, and a line written afterwards resolved its side from them.
 *
 * Read before any round releases the position, so each side is still found by the position it holds.
 */
export function releaseDepartedTeamLineUps({
  tournamentRecord,
  drawDefinition,
  drawPositions,
  matchUpsMap,
  structureId,
  context,
  event,
}: ReleaseDepartedTeamLineUpsArgs): MatchUp[] {
  if (!drawPositions.length) return [];
  const resolvedMap = matchUpsMap ?? getMatchUpsMap({ drawDefinition });
  const matchUps = resolvedMap?.mappedMatchUps?.[structureId]?.matchUps ?? [];

  const released: MatchUp[] = [];
  for (const matchUp of matchUps) {
    if (matchUp.matchUpType !== TEAM) continue;
    let changed = false;
    for (const drawPosition of drawPositions) {
      const sideNumber = getDrawPositionSideNumber({ drawDefinition, structureId, drawPosition, matchUp });
      const side = sideNumber ? matchUp.sides?.find((candidate) => candidate.sideNumber === sideNumber) : undefined;
      if (side?.lineUp) {
        delete side.lineUp;
        changed = true;
      }
    }
    if (!changed) continue;
    released.push(matchUp);
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
      drawDefinition,
      matchUp,
      context,
      event,
    });
  }
  return released;
}
