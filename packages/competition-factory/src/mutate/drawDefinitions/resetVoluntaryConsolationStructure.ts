import { deleteMatchUpsNotice, modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';

import type { Entry, ItemStructure, MatchUp, Structure } from '@Types/tournamentTypes';

// constants
import { MISSING_DRAW_DEFINITION, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

export function resetVoluntaryConsolationStructure({ tournamentRecord, drawDefinition, resetEntries, event }) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const structure = drawDefinition.structures?.find(
    (structure: Structure) => structure.stage === VOLUNTARY_CONSOLATION,
  );

  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  // a round-robin consolation holds its matchUps and positions in its groups: those are cleared too
  const groups: ItemStructure[] = structure.structures ?? [];
  const removedMatchUpIds = [structure, ...groups].flatMap(
    (item: ItemStructure) => item.matchUps?.map(({ matchUpId }: Pick<MatchUp, 'matchUpId'>) => matchUpId) ?? [],
  );

  structure.positionAssignments = [];
  structure.seedAssignments = [];
  structure.matchUps = [];
  for (const group of groups) {
    group.positionAssignments = [];
    group.seedAssignments = [];
    group.matchUps = [];
  }

  deleteMatchUpsNotice({
    tournamentId: tournamentRecord?.tournamentId,
    action: 'resetVoluntaryConsolationStructure',
    matchUpIds: removedMatchUpIds,
    drawDefinition,
  });

  if (resetEntries) {
    // a draw without an entries list has no consolation entries to reset
    const entries: Entry[] = drawDefinition.entries ?? [];
    const remaining = entries.filter((entry: Entry) => entry.entryStage !== VOLUNTARY_CONSOLATION);
    if (remaining.length !== entries.length) {
      drawDefinition.entries = remaining;
      modifyDrawEntriesNotice({
        tournamentId: tournamentRecord?.tournamentId,
        eventId: event?.eventId,
        drawDefinition,
      });
    }
  }

  modifyDrawNotice({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    drawDefinition,
    structureIds: [structure.structureId],
  });

  return { ...SUCCESS };
}
