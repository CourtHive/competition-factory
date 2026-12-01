// Build-time classifications for methods without an explicit governor namespace.
export const UNSPLIT = {
  // availability arithmetic over the blocks and rails it is handed; one method writes a record
  availabilityGovernor: { mutation: ['applyAvailabilityToTournamentRecord'], query: '*' },
  generationGovernor: { generate: '*' },
  matchUpFormatGovernor: { query: '*' },
  queryGovernor: { query: '*' },
  reportGovernor: { query: '*' },
};

/** Methods a split governor exports outside its namespaces. */
export const UNNAMESPACED = {
  // drawsGovernor's generators
  generate: [
    'autoSeeding',
    'drawMatic',
    'generateAdHocMatchUps',
    'generateAdHocRounds',
    'generateAndPopulatePlayoffStructures',
    'generateConsolationStructure',
    'generateDrawDefinition',
    'generateDrawMaticRound',
    'generateDrawStructuresAndLinks',
    'generateDrawTypeAndModifyDrawDefinition',
    'generateQualifyingStructure',
    'generateSwissRound',
    'generateVoluntaryConsolation',
    // runs the draw generator without attaching: a read, checked like one
    'getDrawFit',
    'getDrawFitProposals',
  ],
  // scoreGovernor's `helpers` namespace and its parsers: functions of their arguments
  query: ['keyValueScore', 'parseMatchUpFormat', 'pointParser', 'repairScore', 'stringifyMatchUpFormat', 'validateSet'],
};

// Availability methods shipped with the open engine signature in 7.48.0.
// Keep those calls source-compatible while typing newly exposed availability methods.
export const availabilityFallback = new Set([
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
]);
