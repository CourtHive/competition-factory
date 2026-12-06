import { deleteMatchUpsNotice, modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';

import type { Entry, MatchUp, Structure } from '@Types/tournamentTypes';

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

  // TODO(B10): Resetting a round-robin consolation leaves its group matches on the record.
  const removedMatchUpIds = structure.matchUps?.map(({ matchUpId }: Pick<MatchUp, 'matchUpId'>) => matchUpId) ?? [];

  structure.positionAssignments = [];
  structure.seedAssignments = [];
  structure.matchUps = [];

  deleteMatchUpsNotice({
    tournamentId: tournamentRecord?.tournamentId,
    action: 'resetVoluntaryConsolationStructure',
    matchUpIds: removedMatchUpIds,
    drawDefinition,
  });

  if (resetEntries) {
    // TODO(B10): Reset with no entries list throws after clearing the structure.
    const before = drawDefinition.entries.length;
    drawDefinition.entries = drawDefinition.entries.filter(
      (entry: Entry) => entry.entryStage !== VOLUNTARY_CONSOLATION,
    );
    if (drawDefinition.entries.length !== before) {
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
