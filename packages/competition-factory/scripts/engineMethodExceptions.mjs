// Build-time classifications for methods without an explicit governor namespace.
export const UNSPLIT = {
  // availability arithmetic over the blocks and rails it is handed; one method writes a record
  availabilityGovernor: { mutation: ['applyAvailabilityToTournamentRecord'], query: '*' },
  generationGovernor: { generate: '*' },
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
    'generateDrawTypeAndModifyDrawDefinition',
    'generateQualifyingStructure',
    'generateSwissRound',
    'generateVoluntaryConsolation',
    // runs the draw generator without attaching: a read, checked like one
    'getDrawFit',
    'getDrawFitProposals',
  ],
  // scoreGovernor's `helpers` namespace and its parsers: functions of their arguments
  query: ['keyValueScore', 'repairScore', 'validateSet'],
};
