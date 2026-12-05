import { modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { nonTeamTieFormatTargetRefusal } from '@Validators/nonTeamTieFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { getTieFormat } from '@Query/hierarchical/getTieFormat';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { findStructure } from '@Acquire/findStructure';
import { isConvertableInteger } from '@Tools/math';
import { numericSortValue } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';
import { INVALID_VALUES, MISSING_MATCHUP, NOT_FOUND } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';

function getOrderedTieFormat({ tieFormat, orderMap }) {
  // TODO(B10): Copying an absent inherited tie format returns undefined before collectionDefinitions is read.
  const orderedTieFormat = copyTieFormat(tieFormat);
  orderedTieFormat.collectionDefinitions?.forEach((collectionDefinition) => {
    const collectionOrder = orderMap[collectionDefinition.collectionId];
    if (collectionOrder) collectionDefinition.collectionOrder = collectionOrder;
  });

  orderedTieFormat.collectionDefinitions?.sort(
    (a, b) => numericSortValue(a.collectionOrder) - numericSortValue(b.collectionOrder),
  );

  return orderedTieFormat;
}

type OrderCollectionDefinitionsArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  structureId?: string;
  matchUpId?: string;
  matchUp?: MatchUp;
  eventId?: string;
  orderMap: { [collectionId: string]: number };
  event?: Event;
};

export function orderCollectionDefinitions({
  tournamentRecord,
  drawDefinition,
  structureId,
  matchUpId,
  orderMap,
  eventId,
  matchUp,
  event,
}: OrderCollectionDefinitionsArgs) {
  // a tieFormat edit on an event or draw that is not TEAM is refused, before anything is written
  const targetRefusal = nonTeamTieFormatTargetRefusal({ drawDefinition, event });
  if (targetRefusal) return decorateResult({ result: targetRefusal, stack: 'orderCollectionDefinitions' });

  if (typeof orderMap !== 'object' || !Object.values(orderMap).every((val) => isConvertableInteger(val)))
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { orderMap },
    });

  const result = structureId ? findStructure({ drawDefinition, structureId }) : undefined;
  if (result?.error) return result;
  const structure = result?.structure;

  if (eventId && event?.tieFormat) {
    updateEventTieFormat({ tournamentRecord, event, orderMap });
  } else if (matchUpId) {
    const result =
      drawDefinition &&
      findDrawMatchUp({
        drawDefinition,
        matchUpId,
      });

    if (result?.error) return result;

    matchUp = result.matchUp;
    if (!matchUp) return { error: MISSING_MATCHUP };

    const tieFormat = getTieFormat({ tournamentRecord, matchUpId, structure, drawDefinition, event })?.tieFormat;

    matchUp.tieFormat = getOrderedTieFormat({
      tieFormat,
      orderMap,
    });
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
      event,
      drawDefinition,
      matchUp,
    });
  } else if (structureId) {
    if (structure?.tieFormat) {
      structure.tieFormat = getOrderedTieFormat({
        tieFormat: structure.tieFormat,
        orderMap,
      });
      updateStructureMatchUps({
        eventId: event?.eventId,
        tournamentRecord,
        drawDefinition,
        structure,
        orderMap,
        event,
      });
      modifyDrawNotice({
        drawDefinition,
        structureIds: [structure.structureId],
      });
    } else if (drawDefinition.tieFormat) {
      updateDrawTieFormat({
        structureIds: [structureId],
        tournamentRecord,
        drawDefinition,
        orderMap,
        event,
      });
    } else if (event?.tieFormat) {
      updateEventTieFormat({
        structureIds: [structureId],
        tournamentRecord,
        orderMap,
        event,
      });
    } else {
      return { error: NOT_FOUND };
    }
  } else if (drawDefinition?.tieFormat) {
    updateDrawTieFormat({ tournamentRecord, drawDefinition, orderMap, event });
  } else {
    return { error: NOT_FOUND };
  }

  return { ...SUCCESS };
}

type UpdateEventTieFormatArgs = {
  tournamentRecord: Tournament;
  structureIds?: string[];
  orderMap: OrderCollectionDefinitionsArgs['orderMap'];
  event: Event;
};

function updateEventTieFormat({
  tournamentRecord,
  structureIds, // allow scoping to only specific structureIds
  orderMap,
  event,
}: UpdateEventTieFormatArgs) {
  const updatedFormat = getOrderedTieFormat({
    tieFormat: event.tieFormat,
    orderMap,
  });
  if (!structureIds?.length) {
    event.tieFormat = updatedFormat;
    // event.tieFormat is a first-class event attribute — cover the change.
    modifyEventNotice({ tournamentId: tournamentRecord?.tournamentId, event });
  }

  for (const drawDefinition of event.drawDefinitions ?? []) {
    updateDrawTieFormat({
      tournamentRecord,
      drawDefinition,
      structureIds,
      orderMap,
      event,
    });
  }
}

type UpdateDrawTieFormatArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  structureIds?: string[];
  orderMap: OrderCollectionDefinitionsArgs['orderMap'];
  event?: Event;
};

function updateDrawTieFormat({
  tournamentRecord,
  drawDefinition,
  structureIds,
  orderMap,
  event,
}: UpdateDrawTieFormatArgs) {
  const tieFormat = drawDefinition.tieFormat ?? event?.tieFormat;
  const updatedFormat = getOrderedTieFormat({
    tieFormat,
    orderMap,
  });
  if (!structureIds?.length) drawDefinition.tieFormat = updatedFormat;
  const modifiedStructureIds: string[] = [];

  for (const structure of drawDefinition.structures ?? []) {
    // if structureIds is present, only modify referenced structures
    if (structureIds?.length && !structureIds.includes(structure.structureId)) continue;

    if (structure.tieFormat || structureIds?.includes(structure.structureId))
      structure.tieFormat = getOrderedTieFormat({
        tieFormat: structure.tieFormat ?? drawDefinition.tieFormat ?? event?.tieFormat,
        orderMap,
      });
    updateStructureMatchUps({
      eventId: event?.eventId,
      tournamentRecord,
      drawDefinition,
      structure,
      orderMap,
      event,
    });
    modifiedStructureIds.push(structure.structureId);
  }
  modifyDrawNotice({ drawDefinition, structureIds: modifiedStructureIds });
}

function updateStructureMatchUps({
  tournamentRecord,
  drawDefinition,
  structure,
  orderMap,
  eventId,
  event,
}: Pick<OrderCollectionDefinitionsArgs, 'tournamentRecord' | 'drawDefinition' | 'orderMap' | 'eventId' | 'event'> & {
  structure: Structure;
}) {
  const matchUps = getAllStructureMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM] },
    structure,
  })?.matchUps;

  for (const matchUp of matchUps) {
    if (matchUp.tieFormat) {
      matchUp.tieFormat = getOrderedTieFormat({
        tieFormat: matchUp.tieFormat,
        orderMap,
      });
      modifyMatchUpNotice({
        tournamentId: tournamentRecord?.tournamentId,
        drawDefinition,
        eventId,
        matchUp,
        event,
      });
    }
  }
}
