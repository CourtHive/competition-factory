import { deleteMatchUpsNotice, modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { modifyDrawEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';

// constants and types
import type { DrawDefinition, Entry, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { MISSING_DRAW_DEFINITION, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { CONTAINER, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type ResetVoluntaryConsolationArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  resetEntries?: boolean;
  event?: Event;
};

export function resetVoluntaryConsolationStructure({
  tournamentRecord,
  drawDefinition,
  resetEntries,
  event,
}: ResetVoluntaryConsolationArgs) {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const structure = drawDefinition.structures?.find(
    (structure: Structure) => structure.stage === VOLUNTARY_CONSOLATION,
  );

  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  // a round-robin consolation holds its matchUps and positions in its groups: those are cleared, and the container,
  // which holds neither, is given neither
  const holders: Structure[] = structuresOf(structure) ?? [structure];
  const removedMatchUpIds = holders.flatMap(
    (holder) => matchUpsOf(holder)?.map(({ matchUpId }: Pick<MatchUp, 'matchUpId'>) => matchUpId) ?? [],
  );

  structure.seedAssignments = [];
  for (const holder of holders) {
    if (holder.structureType === CONTAINER) continue;
    holder.positionAssignments = [];
    holder.seedAssignments = [];
    holder.matchUps = [];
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
