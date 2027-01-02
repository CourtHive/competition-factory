import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { updateTeamLineUp } from '@Mutate/drawDefinitions/updateTeamLineUp';
import { getTargetMatchUps } from '@Query/matchUps/getTargetMatchUps';

// constants and types
import { DrawDefinition, Event, PositionAssignment, Structure, Tournament } from '@Types/tournamentTypes';
import { MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { MatchUpsMap } from '@Types/factoryTypes';
import { HydratedMatchUp } from '@Types/hydrated';

type ResetLineUpsArgs = {
  inContextDrawMatchUps?: HydratedMatchUp[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  inheritance?: boolean;
  structure: Structure;
  assignments?: PositionAssignment[];
  event?: Event;
};
export function resetLineUps({
  inContextDrawMatchUps,
  inheritance = true,
  tournamentRecord,
  drawDefinition,
  matchUpsMap,
  assignments,
  structure,
  event,
}: ResetLineUpsArgs) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const { drawPositions, matchUps, targetMatchUps } = getTargetMatchUps({
    inContextDrawMatchUps,
    matchUpsMap,
    assignments,
    structure,
  });

  // remove all lineUps on appropriate sides of matchUps which include drawPositions
  // this will cause all lineUps to revert back to the team default lineUps (last modification) stored in LINEUPS extension
  for (const inContextMatchUp of targetMatchUps) {
    if (inContextMatchUp.matchUpType !== TEAM_MATCHUP) continue;

    (inContextMatchUp.sides ?? []).forEach((side) => {
      if (side?.sideNumber && side.drawPosition && drawPositions?.includes(side.drawPosition)) {
        const matchUp = matchUps.find(({ matchUpId }) => matchUpId === inContextMatchUp.matchUpId);
        const stored = matchUp?.sides?.find((candidate) => candidate.sideNumber === side.sideNumber);
        if (matchUp && stored) {
          delete stored.lineUp;

          if (inheritance === false) {
            // remove lineup for team participantId from drawDefinition LINE_UP extension
            const tieFormat = inContextMatchUp.tieFormat;
            const participantId = side.participantId;

            if (tieFormat && participantId) {
              updateTeamLineUp({
                drawDefinition,
                participantId,
                lineUp: [],
                tieFormat,
              });
            }
          }

          modifyMatchUpNotice({
            tournamentId: tournamentRecord?.tournamentId,
            context: 'resetLineUps',
            eventId: event?.eventId,
            event,
            drawDefinition,
            matchUp,
          });
        }
      }
    });
  }

  return { ...SUCCESS };
}
