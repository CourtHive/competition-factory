import { availabilityMethodRemoved } from './availabilityMethodRemoved';
import { schemaWriteModeRemoved } from './schemaWriteModeRemoved';
import { ErrorType, METHOD_REMOVED } from '@Constants/errorConditionConstants';

// the 8.0.0 migration guide's section on the outcome pipeline selector
export const OUTCOME_PIPELINE_REMOVED =
  'https://courthive.github.io/competition-factory/docs/migration-8.0.0#the-outcome-pipeline-selector-is-removed';

// the 8.0.0 migration guide's section on the engine and governor routes it removes
export const ENGINE_ROUTE_REMOVED =
  'https://courthive.github.io/competition-factory/docs/migration-8.0.0#engine-and-governor-routes';

// the engine's own methods removed with the selector: they stay on the engine as stubs returning METHOD_REMOVED
const REMOVED_ENGINE_METHODS = ['outcomePipeline', 'getOutcomePipeline'] as const;

// Former score governor routes also mounted on the standalone matchUp engine.
export const REMOVED_SCORE_METHODS = [
  'analyzeSequence',
  'createMatchUp',
  'deduceMatchUpFormat',
  'enrichPointHistory',
  'exportMatchUpJSON',
  'getQuickStats',
  'getSetScoreString',
  'groupByMatch',
  'inferServeSide',
  'mcpValidator',
  'parseCSV',
  'parseMCPPoint',
  'pbpValidator',
  'resolvePointValue',
  'shotParser',
  'shotSplitter',
  'validateMCPMatch',
  'validateMatchUp',
] as const;

// The retired availabilityGovernor's former routes: each stays on the standalone `availability` export.
export const REMOVED_AVAILABILITY_METHODS = [
  'EvaluatorRegistry',
  'applyAvailabilityToTournamentRecord',
  'buildDayRange',
  'buildEdges',
  'buildSchedulingProfileFromUISelections',
  'calculateCapacityStats',
  'calculateCourtHours',
  'clampDragToCollisions',
  'clampToDayRange',
  'compareCapacityCurves',
  'computePlanItemId',
  'courtDayKey',
  'courtKey',
  'createFollowByEvaluator',
  'deriveRailSegments',
  'diffMinutes',
  'extractDay',
  'filterCapacityCurve',
  'findBlocksContainingTime',
  'formatConflicts',
  'generateCapacityCurve',
  'getHighestSeverity',
  'groupConflictsBySeverity',
  'hhmmToMinutes',
  'intervalsOverlap',
  'iterateDayTicks',
  'mergeAdjacentSegments',
  'mergeOverlappingAvailability',
  'minutesToHhmm',
  'overlappingRange',
  'railsToDateAvailability',
  'rangesOverlap',
  'resolveCourtId',
  'resolveStatus',
  'resolveVenueId',
  'runValidationPipeline',
  'sampleCapacityCurve',
  'snapIsoToGranularity',
  'snapToGranularity',
  'sortBlocksByStart',
  'sortEdges',
  'timeInsideBlock',
  'validateDateAvailability',
  'validateSchedulingProfileFormat',
  'validateSegments',
  'venueDayKey',
  'venueKey',
] as const;

const REMOVED_GOVERNOR_METHODS = [
  'addFinishingRounds',
  ...REMOVED_SCORE_METHODS,
  'isAggregateFormat',
  'isValid',
  'validateMatchUpFormat',
  // the rest of the retired matchUpFormat governor: positional functions, now only on tools.formats
  'aggregateDeciderSetNumber',
  'finalSetGoverns',
  'parse',
  'stringify',
  'addGoesTo',
  'generateDrawStructuresAndLinks',
  'getDrawCompleteness',
  'getDrawDefinitionTimeItem',
  'getDrawStructures',
  'getDrawTypeCoercion',
  'getPositionsPlayedOff',
  'hasLuckyRounds',
  'predictDrawCompetitiveBands',
  'updateTeamLineUp',
  'validatePlayoffGroups',
  'applyDerivedRankings',
  'getAwardPoints',
  'isTournamentPublished',
  'isTournamentVisible',
  'isVisiblyPublished',
  'getParticipantPoints',
  'getQualityWinPoints',
  'validateTieFormat',
  'mintCollectionIds',
  'remapDrawDefinitionMatchUpIds',
  'validateCollectionDefinition',
  'setMatchUpState',
  ...REMOVED_AVAILABILITY_METHODS,
] as const;

/**
 * Every removed name a call by name (a queue directive, `invoke`, `ask`) is told about, with the guide section that
 * replaces it, rather than given a bare METHOD_NOT_FOUND: the selector's engine methods, and the governor routes
 * removed because they wrote before refusing (`setMatchUpState`: use `setMatchUpStatus`).
 */
export const BASE_REMOVED_METHODS = [
  'todsAvailabilityToBlocks',
  'dateAvailabilityToBlocks',
  'schemaWriteMode',
  'getSchemaWriteMode',
  ...REMOVED_ENGINE_METHODS,
  ...REMOVED_GOVERNOR_METHODS,
] as const;

export const removedGovernorMethods = new Set<string>(REMOVED_GOVERNOR_METHODS);

export type MethodRemovedResult = {
  error: ErrorType;
  context: { method: string; option?: string; migration: string };
  success?: undefined;
};

/**
 * What a removed method or option returns in place of its old answer: `METHOD_REMOVED`, naming it (and the option, for
 * a removed option) and the guide's
 * section that replaces it. An error result, never a throw, so a caller that still makes the call is told, not broken.
 */
export function methodRemoved(
  method: string,
  option?: string,
  migration = OUTCOME_PIPELINE_REMOVED,
): MethodRemovedResult {
  return { error: METHOD_REMOVED, context: { method, ...(option ? { option } : {}), migration } };
}

// The four older routes retain their original error details. Direct and by-name calls use one lookup.
export function removedMethodResult(method: string): MethodRemovedResult | undefined {
  if (method === 'todsAvailabilityToBlocks' || method === 'dateAvailabilityToBlocks')
    return availabilityMethodRemoved(method);
  if (method === 'schemaWriteMode' || method === 'getSchemaWriteMode') return schemaWriteModeRemoved(method);
  if ((REMOVED_ENGINE_METHODS as readonly string[]).includes(method)) return methodRemoved(method);
  return removedGovernorMethods.has(method) ? methodRemoved(method, undefined, ENGINE_ROUTE_REMOVED) : undefined;
}
