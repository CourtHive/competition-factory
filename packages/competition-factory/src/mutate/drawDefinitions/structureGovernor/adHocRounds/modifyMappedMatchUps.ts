import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';

import type { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';

export function modifyMappedMatchUps({
  params,
  modMap,
  structure,
}: {
  params: { tournamentRecord?: Tournament; drawDefinition: DrawDefinition; event?: Event };
  modMap: Record<string, number>;
  structure: { matchUps: MatchUp[] };
}) {
  const { tournamentRecord, drawDefinition, event } = params;
  for (const matchUp of structure.matchUps) {
    if (modMap[matchUp.matchUpId]) {
      matchUp.roundNumber = modMap[matchUp.matchUpId];
      modifyMatchUpNotice({
        tournamentId: tournamentRecord?.tournamentId,
        eventId: event?.eventId,
        event,
        drawDefinition,
        matchUp,
      });
    }
  }
}
