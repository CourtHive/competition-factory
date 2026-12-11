import { addMatchUpsNotice, modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';
import { addTimeItem } from '@Mutate/timeItems/addTimeItem';
import { addGoesTo } from '@Query/matchUps/addGoesTo';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { xa } from '@Tools/extractAttributes';

// constants and types
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import type {
  DrawDefinition,
  DrawLink,
  DrawLinkSource,
  Event,
  MatchUp,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';
import {
  EXISTING_STRUCTURE,
  INVALID_STRUCTURE,
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
} from '@Constants/errorConditionConstants';

/** what a caller passes: the structures and links to attach, and the ids the engine resolved them from */
export type AttachStructuresRequest = Omit<AttachStructuresArgs, 'itemType'> & {
  tournamentId?: string;
  eventId?: string;
};

export function attachConsolationStructures(params: AttachStructuresRequest) {
  return attachStructures({
    ...params,
    itemType: 'attachConsolationStructures',
  });
}

export function attachPlayoffStructures(params: AttachStructuresRequest) {
  return attachStructures({ ...params, itemType: 'attachPlayoffStructures' });
}

type AttachStructuresArgs = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpModifications?: { matchUp?: Partial<MatchUp> }[];
  structures: Structure[];
  links?: DrawLink[];
  itemType?: string;
  event?: Event;
};
export function attachStructures(params: AttachStructuresArgs): ResultType & { addedStructureIds?: string[] } {
  const { itemType = 'attachStructures', tournamentRecord, drawDefinition, event } = params;
  const stack = 'attachStructures';

  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  const givenLinks = params.links ?? [];
  if (!Array.isArray(params.structures) || !Array.isArray(givenLinks))
    return decorateResult({ result: { error: INVALID_VALUES }, stack });

  // the draw stores its own copies of the structures, links and matchUp modifications: every later write to them
  // (positions, results, a modification's merged matchUp) would otherwise be made to the caller's objects
  const structures = makeDeepCopy(params.structures, false, true);
  const links = makeDeepCopy(givenLinks, false, true);
  const matchUpModifications = makeDeepCopy(params.matchUpModifications, false, true);

  const linkHash = (link: { source: DrawLinkSource; target: DrawLink['target'] }) =>
    [
      link.source.structureId,
      link.source.roundNumber || link.source.finishingPositions?.join('|'),
      link.target.roundNumber,
    ].join('|');

  const existingLinkHashes = drawDefinition.links?.map(linkHash);

  const duplicateLink = links.some((link) => {
    const hash = linkHash(link);
    return existingLinkHashes?.includes(hash);
  });

  if (duplicateLink)
    return decorateResult({
      result: { error: EXISTING_STRUCTURE },
      info: 'playoff structure exists',
      stack,
    });

  // validate that all link structureIds reference valid structures
  if (links.length) {
    const allStructureIds = new Set([
      ...(drawDefinition.structures?.map(({ structureId }) => structureId) ?? []),
      ...structures.map(({ structureId }) => structureId),
    ]);

    const invalidLinks = links.filter(
      (link) => !allStructureIds.has(link.source.structureId) || !allStructureIds.has(link.target.structureId),
    );

    if (invalidLinks.length)
      return decorateResult({
        result: { error: INVALID_STRUCTURE },
        info: 'links reference non-existent structures',
        context: {
          invalidLinks: invalidLinks.map((l) => ({ source: l.source.structureId, target: l.target.structureId })),
        },
        stack,
      });
  }

  const generatedStructureIds = new Set(structures.map(({ structureId }) => structureId));
  const existingStructureIds = drawDefinition.structures?.map(({ structureId }) => structureId);

  // replace any existing structures with newly generated structures
  // this is done because it is possible that a structure exists without matchUps
  const nextStructures = (drawDefinition.structures ?? []).map((structure) => {
    return generatedStructureIds.has(structure.structureId)
      ? structures.find(({ structureId }) => structureId === structure.structureId)
      : structure;
  }) as Structure[];

  const newStructures = structures?.filter(({ structureId }) => !existingStructureIds?.includes(structureId));
  if (newStructures.length) nextStructures.push(...newStructures);

  // a draw that stores no links list is given one for the links attached (as qualifying generation gives one)
  const nextLinks = links.length ? [...(drawDefinition.links ?? []), ...links] : drawDefinition.links;

  // Refuse before writing: the edges are derived on a copy of the draw as it would be, so a malformed link is an
  // error before any link, structure or edge is written (the same trial `storeGoesTo` makes).
  const candidate = { ...drawDefinition, structures: nextStructures, links: nextLinks };
  const trial = addGoesTo({ drawDefinition: makeDeepCopy(candidate, false, true) });
  if (trial.error) return decorateResult({ result: trial, stack });

  if (links.length) (drawDefinition.links ??= []).push(...links);
  drawDefinition.structures = nextStructures;

  // addGoesTo writes the stored edges (and loser finishing ranges) of the matchUps that feed the new
  // structures: those matchUps changed, and each is announced below unless a modification covers it
  const existingMatchUps = (drawDefinition.structures ?? [])
    .filter(({ structureId }) => existingStructureIds?.includes(structureId) && !generatedStructureIds.has(structureId))
    .flatMap((structure) => getAllStructureMatchUps({ structure })?.matchUps ?? []);
  const edgesOf = (matchUp: MatchUp) =>
    JSON.stringify([matchUp.winnerMatchUpId, matchUp.loserMatchUpId, matchUp.finishingPositionRange]);
  const edgesBefore = new Map(existingMatchUps.map((matchUp) => [matchUp.matchUpId, edgesOf(matchUp)]));

  const goesTo = addGoesTo({ drawDefinition });
  if (goesTo.error) return decorateResult({ result: goesTo, stack });

  const matchUps = structures.map((structure) => getAllStructureMatchUps({ structure })?.matchUps ?? []).flat();

  addMatchUpsNotice({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    drawDefinition,
    matchUps,
  });

  const structureIds = structures.map(({ structureId }) => structureId);
  modifyDrawNotice({ drawDefinition, structureIds });

  if (matchUpModifications?.length) {
    const modifiedMatchUpMap: Record<string, { matchUp?: Partial<MatchUp> }> = {};
    matchUpModifications.forEach((modification) => {
      const matchUpId = modification.matchUp?.matchUpId;
      if (matchUpId) {
        modifiedMatchUpMap[matchUpId] = modification;
      }
    });

    // This is necessary to support external data stores in client/server architectures
    // where the data store, e.g. Mongo, requires additional attributes to be present
    // for each matchUp for which there are modifications, merge matchUp in state with modifications
    // also descend into tieMatchUps, when present, with the same logic
    const modifyStructureMatchUps = (structure: Structure) => {
      // a structure that holds no matchUps has none to modify
      matchUpsOf(structure)?.forEach((matchUp) => {
        if (modifiedMatchUpMap[matchUp.matchUpId]) {
          // only a modification that names a matchUp is in the map
          const { tieMatchUps, ...attribs } = modifiedMatchUpMap[matchUp.matchUpId].matchUp as Partial<MatchUp>;
          Object.assign(matchUp, attribs);
          if (tieMatchUps?.length) {
            const modifiedTieMatchUpsMap: Partial<Record<string, MatchUp>> = {};
            tieMatchUps.forEach(
              (modifiedTieMatchUp: MatchUp) =>
                (modifiedTieMatchUpsMap[modifiedTieMatchUp.matchUpId] = modifiedTieMatchUp),
            );
            matchUp.tieMatchUps?.forEach((tm: MatchUp) => Object.assign(tm, modifiedTieMatchUpsMap[tm.matchUpId]));
          }
          modifiedMatchUpMap[matchUp.matchUpId].matchUp = matchUp;
          // The payload is pre-built from `matchUpModifications`, so `event` and `drawDefinition`
          // have to be merged in here rather than at an inline call — `event` is what lets the
          // notice carry the origin, `drawDefinition` what lets it name the structure. The extra
          // draw notice this triggers collapses onto the one dispatched above: `modifyDrawNotice`
          // keys by `drawDefinition.drawId`.
          // the modification's matchUp is, as of the line above, the stored one
          modifyMatchUpNotice({ ...modifiedMatchUpMap[matchUp.matchUpId], drawDefinition, matchUp, event });
        }
      });
    };

    // pre-existing structures must be updated if any matchUpModifications were passed into this method
    drawDefinition.structures.forEach((structure) => {
      if (existingStructureIds?.includes(structure.structureId)) {
        const subStructures = structuresOf(structure);
        if (subStructures) {
          for (const subStructure of subStructures) {
            modifyStructureMatchUps(subStructure);
          }
        } else {
          modifyStructureMatchUps(structure);
        }
      }
    });
  }

  const modifiedMatchUpIds = new Set(matchUpModifications?.map((modification) => modification.matchUp?.matchUpId));
  for (const matchUp of existingMatchUps) {
    if (modifiedMatchUpIds.has(matchUp.matchUpId) || edgesBefore.get(matchUp.matchUpId) === edgesOf(matchUp)) continue;
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      context: itemType,
      drawDefinition,
      matchUp,
      event,
    });
  }

  const addedStructureIds = newStructures.map(xa('structureId'));

  if (tournamentRecord) {
    const itemValue = { structureIds, drawId: drawDefinition.drawId };
    const timeItem = {
      itemValue,
      itemType,
    };
    addTimeItem({ element: tournamentRecord, timeItem });
  }

  return { ...SUCCESS, addedStructureIds };
}
