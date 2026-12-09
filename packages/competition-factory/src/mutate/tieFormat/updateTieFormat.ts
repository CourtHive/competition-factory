import { generateCollectionMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { compareTieFormats } from '@Query/hierarchical/tieFormats/compareTieFormats';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { getTieFormat } from '@Query/hierarchical/tieFormats/getTieFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { writeTieFormat } from '@Mutate/tieFormat/writeTieFormat';
import { instanceCount, intersection } from '@Tools/arrays';
import { validUpdate } from '@Validators/validUpdate';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { xa } from '@Tools/extractAttributes';
import {
  addMatchUpsNotice,
  deleteMatchUpsNotice,
  modifyDrawNotice,
  modifyMatchUpNotice,
} from '@Mutate/notifications/drawNotifications';

// constants and types
import { DrawDefinition, Event, MatchUp, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import { TEAM } from '@Constants/matchUpTypes';
import {
  CANNOT_MODIFY_TIEFORMAT,
  ErrorType,
  INVALID_MATCHUP,
  INVALID_TIE_FORMAT,
  MISSING_DRAW_DEFINITION,
  MISSING_TIE_FORMAT,
} from '@Constants/errorConditionConstants';

/** each collection's matchUps count, by collectionId */
type CollectionCounts = { [collectionId: string]: number };

// used to determine that all collections have the same collectionIds.
// A collection present only in `to` is a change from zero lines, so its lines are generated rather than the
// format being stored without them; a collection with no lines in `to` is not a change.
function checkStructureMatchUpCounts({ from, to }: { from: CollectionCounts; to: CollectionCounts }) {
  const referenceKeys = Object.keys(from);
  const sameKeys = intersection(referenceKeys, Object.keys(to)).length === referenceKeys.length;
  const addedKeys = Object.keys(to).filter((collectionId) => !(collectionId in from) && to[collectionId] > 0);

  const differentMatchUpsCount = referenceKeys.filter((collectionId) => from[collectionId] !== to[collectionId]);
  const matchUpsCountChanges = differentMatchUpsCount
    .map((collectionId) => ({
      countChange: to[collectionId] - from[collectionId],
      collectionId,
    }))
    .concat(addedKeys.map((collectionId) => ({ countChange: to[collectionId], collectionId })));

  const sameMatchUpsCount = referenceKeys.every((key) => from[key] === to[key]);
  const equivalent = sameKeys && sameMatchUpsCount && !addedKeys.length;
  return { equivalent, matchUpsCountChanges };
}

type UpdateTieFormatArgs = {
  updateInProgressMatchUps?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  structure?: Structure;
  tieFormat: TieFormat;
  matchUp?: MatchUp;
  eventId?: string;
  uuids?: string[];
  event?: Event;
};

type UpdateTieFormatResult = {
  modifiedStructuresCount?: number;
  modifiedMatchUpsCount?: number;
  addedMatchUpsCount?: number;
  modifiedCount?: number;
  tieFormat?: TieFormat;
  error?: ErrorType;
};

export function updateTieFormat({
  updateInProgressMatchUps,
  tournamentRecord,
  drawDefinition,
  structure,
  tieFormat,
  eventId,
  matchUp,
  event,
  uuids,
}: UpdateTieFormatArgs): UpdateTieFormatResult {
  const stack = 'updateTieFormat';
  const tournamentId = tournamentRecord?.tournamentId;
  let modifiedStructuresCount = 0;
  let modifiedMatchUpsCount = 0;
  let addedMatchUpsCount = 0;
  let modifiedCount = 0;

  const countCollectionMatchUps = (format?: TieFormat): Record<string, number> =>
    (format?.collectionDefinitions ?? []).reduce<Record<string, number>>((instanceMap, def) => {
      instanceMap[def.collectionId] = (instanceMap[def.collectionId] || 0) + (def.matchUpCount ?? 0);
      return instanceMap;
    }, {});

  const collectionMap = countCollectionMatchUps(tieFormat);

  // a matchUp may carry an inline tieFormat or, after aggregateTieFormats, only a reference into event.tieFormats
  const resolveMatchUpTieFormat = (matchUp: MatchUp) =>
    matchUp.tieFormat ??
    (matchUp.tieFormatId ? event?.tieFormats?.find((tf) => tf.tieFormatId === matchUp.tieFormatId) : undefined);

  const matchingCollections = (matchUp: MatchUp) => {
    const matchUpTieFormat = resolveMatchUpTieFormat(matchUp);
    if (!matchUpTieFormat) return false;
    return checkStructureMatchUpCounts({ from: countCollectionMatchUps(matchUpTieFormat), to: collectionMap })
      .equivalent;
  };

  const drawDefaultTieFormat = getTieFormat({ drawDefinition })?.tieFormat;
  const eventDefaultTieFormat = getTieFormat({ event })?.tieFormat;

  if (event && eventId) {
    const eventDrawsResult = processEventDrawDefinitions();
    if (eventDrawsResult?.error) return decorateResult({ result: eventDrawsResult, stack });
    writeTieFormat({ target: event, tieFormat: copyTieFormat(tieFormat), event });
    modifiedCount += 1;
  } else if (matchUp) {
    if (!matchUp.tieMatchUps) {
      return decorateResult({ result: { error: INVALID_MATCHUP }, stack });
    }
    // ensure that all tieMatchUps are referenced by tieFormat
    const matchUpMap = instanceCount(matchUp.tieMatchUps?.map(({ collectionId }) => collectionId));
    const check = checkStructureMatchUpCounts({
      to: collectionMap,
      from: matchUpMap,
    });
    const { changes, changesArePossible, cannotChangeReaon } = getMatchUpChangesArePossible({
      matchUp,
      check,
    });

    if (check.equivalent) {
      if (validUpdate({ matchUp, updateInProgressMatchUps })) {
        writeTieFormat({ target: matchUp, tieFormat: copyTieFormat(tieFormat), event });
        modifiedCount += 1;
      } else {
        return decorateResult({
          result: { error: CANNOT_MODIFY_TIEFORMAT },
          info: 'matchUp is IN_PROGRESS or COMPLETE',
          stack,
        });
      }
    } else if (changesArePossible) {
      makeChanges({ tieFormat, matchUp, changes, uuids });
    } else {
      return decorateResult({
        context: { collectionMap, matchUpMap },
        result: { error: INVALID_TIE_FORMAT },
        info: cannotChangeReaon || 'specified changes not possible',
        stack,
      });
    }

    modifiedMatchUpsCount += 1;
    modifyMatchUpNotice({
      eventId: event?.eventId,
      event,
      context: stack,
      drawDefinition,
      tournamentId,
      matchUp,
    });
  } else if (structure) {
    // all TEAM matchUps within the structure have tieMatchUps which were created following a tieFormat which occurs higher in the hierarchy
    // attaching a tieFormat to the structure must ensure that affected TEAM matchUps within the structure all have appropriate tieMatchUps
    // therefore those that fail to match the modified tieFormat MUST have an appropriate tieFormat attached from higher in the hierarchy
    const inheritedTieFormat = drawDefaultTieFormat ?? eventDefaultTieFormat;
    const structureResult = processStructure({ inheritedTieFormat, structure });
    if (structureResult?.error) return decorateResult({ result: structureResult, stack });
    const modified = structureResult?.modifiedMatchUpsCount;

    if (modified) {
      modifiedMatchUpsCount += modified;
      modifiedStructuresCount += 1;
      modifiedCount += 1;
    }

    const existingStructureTieFormat =
      structure.tieFormat ??
      (structure.tieFormatId ? getTieFormat({ drawDefinition, structure, event })?.tieFormat : undefined);
    const different =
      !existingStructureTieFormat ||
      compareTieFormats({
        ancestor: existingStructureTieFormat,
        descendant: tieFormat,
      }).different;

    if (different) {
      writeTieFormat({ target: structure, tieFormat: copyTieFormat(tieFormat), event });
      modifiedStructuresCount += 1;
      modifiedCount += 1;
    }

    (modified || different) &&
      drawDefinition &&
      modifyDrawNotice({
        structureIds: [structure.structureId],
        eventId: event?.eventId,
        drawDefinition,
      });
  } else if (drawDefinition) {
    const drawResult = processDrawDefinition({ drawDefinition });
    if (drawResult?.error) return decorateResult({ result: drawResult, stack });
    writeTieFormat({ target: drawDefinition, tieFormat: copyTieFormat(tieFormat), event });
    modifiedCount += 1;
  } else {
    return { error: MISSING_DRAW_DEFINITION };
  }

  return {
    modifiedStructuresCount,
    modifiedMatchUpsCount,
    addedMatchUpsCount,
    modifiedCount,
    ...SUCCESS,
    tieFormat,
  };

  /**
   * Apply to every drawDefinition in the event, stopping at the first failure.
   *
   * Extracted so `updateTieFormat` stays under the cognitive-complexity threshold
   * of 30 — adding the error checks this fix requires took it to 32.
   */
  function processEventDrawDefinitions(): ResultType | undefined {
    for (const drawDefinition of event?.drawDefinitions ?? []) {
      const drawResult = processDrawDefinition({ drawDefinition });
      if (drawResult?.error) return drawResult;
    }
    return undefined;
  }

  function processDrawDefinition({
    drawDefinition,
  }: {
    drawDefinition: DrawDefinition;
  }): ResultType & { modifiedStructureIds?: string[] } {
    const structures = drawDefinition.structures ?? [];
    const modifiedStructureIds: string[] = [];

    for (const structure of structures) {
      // if a sub-structure has a tieFormat then setting drawDefinition.tieFormat will have no effect
      if (structure.tieFormat || structure.tieFormatId) continue;

      const inheritedTieFormat = eventDefaultTieFormat;
      // `processStructure` can return MISSING_TIE_FORMAT. Reading only
      // `modifiedMatchUpsCount` discarded it, and this function returned a NUMBER
      // so it could not have propagated one anyway — a real failure surfaced as
      // "nothing was modified" and the mutation reported success.
      const structureResult = processStructure({ inheritedTieFormat, structure });
      if (structureResult?.error) return structureResult;
      const modifiedCount = structureResult?.modifiedMatchUpsCount;

      if (modifiedCount) {
        modifiedStructuresCount += 1;
        modifiedMatchUpsCount += modifiedCount;
        const structureId = structure.structureId;
        modifiedStructureIds.push(structureId);
      }
    }

    modifyDrawNotice({
      structureIds: modifiedStructureIds,
      eventId: event?.eventId,
      drawDefinition,
    });

    return { ...SUCCESS, modifiedStructureIds };
  }

  function processStructure({
    inheritedTieFormat,
    structure,
  }: {
    inheritedTieFormat?: TieFormat;
    structure: Structure;
  }): ResultType & {
    modifiedMatchUpsCount?: number;
  } {
    let modifiedMatchUpsCount = 0;
    const structureMatchUps =
      getAllStructureMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM] },
        structure,
      })?.matchUps ?? [];

    for (const matchUp of structureMatchUps) {
      const validToUpdate = validUpdate({ matchUp, updateInProgressMatchUps });

      let modified = false;
      const tieMatchUpsMap = instanceCount(matchUp.tieMatchUps?.map(({ collectionId }) => collectionId));
      const check = checkStructureMatchUpCounts({
        from: tieMatchUpsMap,
        to: collectionMap,
      });
      if (!check.equivalent) {
        const { changes, changesArePossible } = getMatchUpChangesArePossible({
          matchUp,
          check,
        });

        if (changesArePossible && !matchUp.tieFormat && !matchUp.tieFormatId) {
          makeChanges({ changes, matchUp, tieFormat, uuids });
          // the TEAM matchUp now carries its own tieFormat: announced, though not counted as modified
          modifyMatchUpNotice({
            tournamentId: tournamentRecord?.tournamentId,
            drawDefinition,
            context: stack,
            eventId,
            matchUp,
            event,
          });
        } else if (inheritedTieFormat) {
          const matchUpTieFormat = resolveMatchUpTieFormat(matchUp);
          const different =
            !matchUpTieFormat ||
            compareTieFormats({
              ancestor: inheritedTieFormat,
              descendant: matchUpTieFormat,
            }).different;

          if (different) {
            writeTieFormat({ target: matchUp, tieFormat: inheritedTieFormat, event });
            modified = true;
          }
        } else {
          return decorateResult({
            result: { error: MISSING_TIE_FORMAT },
            stack,
          });
        }
      } else if ((matchUp.tieFormat || matchUp.tieFormatId) && matchingCollections(matchUp) && validToUpdate) {
        writeTieFormat({ target: matchUp, tieFormat: copyTieFormat(tieFormat), event });
        modified = true;
      }

      if (modified) {
        modifiedMatchUpsCount += 1;
        modifyMatchUpNotice({
          tournamentId: tournamentRecord?.tournamentId,
          drawDefinition,
          context: stack,
          eventId,
          matchUp,
          event,
        });
      }
    }

    return { modifiedMatchUpsCount };
  }

  function makeChanges({
    uuids,
    matchUp,
    tieFormat,
    changes,
  }: {
    uuids?: string[];
    matchUp: MatchUp;
    tieFormat: TieFormat;
    changes: CollectionCountChange[];
  }) {
    writeTieFormat({ target: matchUp, tieFormat: copyTieFormat(tieFormat), event });
    const matchUpIdsRemoved: string[] = [];
    const matchUpsAdded: MatchUp[] = [];

    // Each change names a collection of this match-up's tieMatchUps or of the target format; a collection new to
    // the match-up starts its lines at position 1.
    changes.forEach((change) => {
      if (change.countChange > 0) {
        const collectionPositionOffset = Math.max(
          0,
          ...matchUp
            .tieMatchUps!.filter((tieMatchUp) => tieMatchUp.collectionId === change.collectionId)
            .map(xa('collectionPosition')),
        );
        // A positive difference has a count in this target format.
        const collectionDefinition = tieFormat.collectionDefinitions.find(
          (def) => def.collectionId === change.collectionId,
        )!;
        const newMatchUps: MatchUp[] = generateCollectionMatchUps({
          matchUpsLimit: change.countChange,
          collectionPositionOffset,
          collectionDefinition,
          matchUp,
          uuids,
        });
        matchUpsAdded.push(...makeDeepCopy(newMatchUps, false, true));
        addedMatchUpsCount += matchUpsAdded.length;
        matchUp.tieMatchUps!.push(...newMatchUps);
      } else {
        const tieMatchUpIdsToRemove = change.toBePlayedTieMatchUpIds.slice(0, Math.abs(change.countChange));
        matchUpIdsRemoved.push(...tieMatchUpIdsToRemove);
        matchUp.tieMatchUps = matchUp.tieMatchUps!.filter(
          ({ matchUpId }) => !tieMatchUpIdsToRemove.includes(matchUpId),
        );
      }
    });

    matchUpsAdded.length &&
      addMatchUpsNotice({
        matchUps: matchUpsAdded,
        drawDefinition,
        tournamentId,
        eventId,
      });

    matchUpIdsRemoved.length &&
      deleteMatchUpsNotice({
        matchUpIds: matchUpIdsRemoved,
        action: 'updateTieFormat',
        drawDefinition,
        tournamentId,
        eventId,
      });

    return { matchUpIdsRemoved, matchUpsAdded };
  }
}

type CollectionCountChange = {
  toBePlayedTieMatchUpIds: string[];
  collectionId: string;
  countChange: number;
};

function getMatchUpChangesArePossible({
  check,
  matchUp,
}: {
  check: ReturnType<typeof checkStructureMatchUpCounts>;
  matchUp: MatchUp;
}) {
  let cannotChangeReaon = '';
  const changes: CollectionCountChange[] = [];

  const changesArePossible = check.matchUpsCountChanges.every(({ collectionId, countChange }) => {
    const toBePlayedTieMatchUpIds = matchUp
      .tieMatchUps!.filter(
        (tieMatchUp) => tieMatchUp.collectionId === collectionId && tieMatchUp.matchUpStatus === TO_BE_PLAYED,
      )
      .map(xa('matchUpId'));

    const possibleToChange = toBePlayedTieMatchUpIds.length + countChange >= 0 || countChange > 0;

    if (!possibleToChange && countChange < 0) cannotChangeReaon = 'Insufficient TO_BE_PLAYED matchUps';

    changes.push({
      toBePlayedTieMatchUpIds,
      collectionId,
      countChange,
    });
    return possibleToChange;
  });
  return { changesArePossible, changes, cannotChangeReaon };
}
