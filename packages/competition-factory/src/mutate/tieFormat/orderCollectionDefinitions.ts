import { modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { nonTeamTieFormatTargetRefusal } from '@Validators/nonTeamTieFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { writeTieFormat } from '@Mutate/tieFormat/writeTieFormat';
import { getTieFormat } from '@Query/hierarchical/getTieFormat';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { findStructure } from '@Acquire/findStructure';
import { isConvertableInteger } from '@Tools/math';
import { numericSortValue } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';
import { INVALID_VALUES, MISSING_MATCHUP, NOT_FOUND } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';

function getOrderedTieFormat({ tieFormat, orderMap }: { tieFormat?: TieFormat; orderMap: OrderMap }) {
  const orderedTieFormat = copyTieFormat(tieFormat);
  if (!orderedTieFormat) return undefined;
  orderedTieFormat.collectionDefinitions?.forEach((collectionDefinition) => {
    const collectionOrder = orderMap[collectionDefinition.collectionId];
    if (collectionOrder) collectionDefinition.collectionOrder = collectionOrder;
  });

  orderedTieFormat.collectionDefinitions?.sort(
    (a, b) => numericSortValue(a.collectionOrder) - numericSortValue(b.collectionOrder),
  );

  return orderedTieFormat;
}

type OrderMap = { [collectionId: string]: number };
type TieFormatTarget = { tieFormat?: TieFormat; tieFormatId?: string };

// after aggregateTieFormats an object holds only a reference into event.tieFormats, so both forms are read and written
function hasTieFormat(target?: TieFormatTarget) {
  return !!(target?.tieFormat ?? target?.tieFormatId);
}

function resolveObjectTieFormat(target: TieFormatTarget | undefined, event?: Event) {
  if (target?.tieFormat) return target.tieFormat;
  if (target?.tieFormatId) return event?.tieFormats?.find((tf) => tf.tieFormatId === target.tieFormatId);
  return undefined;
}

function writeOrderedTieFormat({
  forkCache,
  orderMap,
  target,
  event,
  tieFormat = resolveObjectTieFormat(target, event),
}: {
  forkCache: Map<string, TieFormat>;
  tieFormat?: TieFormat;
  target: TieFormatTarget;
  orderMap: OrderMap;
  event?: Event;
}) {
  const orderedTieFormat = getOrderedTieFormat({ tieFormat, orderMap });
  if (orderedTieFormat) writeTieFormat({ target, tieFormat: orderedTieFormat, event, forkCache });
  return !!orderedTieFormat;
}

type OrderCollectionDefinitionsArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  structureId?: string;
  matchUpId?: string;
  matchUp?: MatchUp;
  eventId?: string;
  orderMap: OrderMap;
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

  // one fork cache for the whole operation, so a shared tieFormat is not split into identical copies
  const forkCache = new Map<string, TieFormat>();

  if (eventId && hasTieFormat(event)) {
    updateEventTieFormat({ tournamentRecord, event: event!, orderMap, forkCache });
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
    if (!writeOrderedTieFormat({ target: matchUp, tieFormat, orderMap, event, forkCache })) return { error: NOT_FOUND };
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: event?.eventId,
      event,
      drawDefinition,
      matchUp,
    });
  } else if (structureId) {
    if (structure && hasTieFormat(structure)) {
      writeOrderedTieFormat({ target: structure, orderMap, event, forkCache });
      updateStructureMatchUps({
        eventId: event?.eventId,
        tournamentRecord,
        drawDefinition,
        structure,
        forkCache,
        orderMap,
        event,
      });
      modifyDrawNotice({
        drawDefinition,
        structureIds: [structure.structureId],
      });
    } else if (hasTieFormat(drawDefinition)) {
      updateDrawTieFormat({
        structureIds: [structureId],
        tournamentRecord,
        drawDefinition,
        forkCache,
        orderMap,
        event,
      });
    } else if (event && hasTieFormat(event)) {
      updateEventTieFormat({
        structureIds: [structureId],
        tournamentRecord,
        forkCache,
        orderMap,
        event,
      });
    } else {
      return { error: NOT_FOUND };
    }
  } else if (hasTieFormat(drawDefinition)) {
    updateDrawTieFormat({ tournamentRecord, drawDefinition, orderMap, event, forkCache });
  } else {
    return { error: NOT_FOUND };
  }

  return { ...SUCCESS };
}

type UpdateEventTieFormatArgs = {
  forkCache: Map<string, TieFormat>;
  tournamentRecord: Tournament;
  structureIds?: string[];
  orderMap: OrderMap;
  event: Event;
};

function updateEventTieFormat({
  tournamentRecord,
  structureIds, // allow scoping to only specific structureIds
  forkCache,
  orderMap,
  event,
}: UpdateEventTieFormatArgs) {
  const eventTieFormat = resolveObjectTieFormat(event, event);
  if (!structureIds?.length) {
    writeOrderedTieFormat({ target: event, tieFormat: eventTieFormat, orderMap, event, forkCache });
    // event.tieFormat is a first-class event attribute — cover the change.
    modifyEventNotice({ tournamentId: tournamentRecord?.tournamentId, event });
  }

  for (const drawDefinition of event.drawDefinitions ?? []) {
    updateDrawTieFormat({
      inheritedTieFormat: eventTieFormat,
      tournamentRecord,
      drawDefinition,
      structureIds,
      forkCache,
      orderMap,
      event,
    });
  }
}

type UpdateDrawTieFormatArgs = {
  forkCache: Map<string, TieFormat>;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  inheritedTieFormat?: TieFormat;
  structureIds?: string[];
  orderMap: OrderMap;
  event?: Event;
};

function updateDrawTieFormat({
  inheritedTieFormat,
  tournamentRecord,
  drawDefinition,
  structureIds,
  forkCache,
  orderMap,
  event,
}: UpdateDrawTieFormatArgs) {
  // the event's tieFormat as it was before this operation reordered it
  const eventTieFormat = inheritedTieFormat ?? resolveObjectTieFormat(event, event);
  const drawTieFormat = resolveObjectTieFormat(drawDefinition, event) ?? eventTieFormat;
  if (!structureIds?.length)
    writeOrderedTieFormat({ target: drawDefinition, tieFormat: drawTieFormat, orderMap, event, forkCache });
  const modifiedStructureIds: string[] = [];

  for (const structure of drawDefinition.structures ?? []) {
    // if structureIds is present, only modify referenced structures
    if (structureIds?.length && !structureIds.includes(structure.structureId)) continue;

    if (hasTieFormat(structure) || structureIds?.includes(structure.structureId))
      writeOrderedTieFormat({
        tieFormat: resolveObjectTieFormat(structure, event) ?? drawTieFormat,
        target: structure,
        forkCache,
        orderMap,
        event,
      });
    updateStructureMatchUps({
      eventId: event?.eventId,
      tournamentRecord,
      drawDefinition,
      structure,
      forkCache,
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
  forkCache,
  structure,
  orderMap,
  eventId,
  event,
}: Pick<OrderCollectionDefinitionsArgs, 'tournamentRecord' | 'drawDefinition' | 'orderMap' | 'eventId' | 'event'> & {
  forkCache: Map<string, TieFormat>;
  structure: Structure;
}) {
  const matchUps = getAllStructureMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM] },
    structure,
  })?.matchUps;

  for (const matchUp of matchUps) {
    if (hasTieFormat(matchUp)) {
      writeOrderedTieFormat({ target: matchUp, orderMap, event, forkCache });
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
