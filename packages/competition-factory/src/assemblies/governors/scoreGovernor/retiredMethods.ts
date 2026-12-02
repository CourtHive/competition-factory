// Positional functions that left the score governor at 8.0.0. Each lives on `tools.scoring` (the two format aliases on
// `tools.formats` as `parse` and `stringify`); an engine that imports the governor reports the named removal.
const scoreQuery = [
  'calculateMatchStatistics',
  'getEpisodes',
  'getScore',
  'getScoreboard',
  'getWinner',
  'isComplete',
  'toStatObjects',
  'validateMatchUpScore',
  'validateSetScore',
] as const;
const scoreMutate = ['addPoint', 'calculatePointsTo'] as const;
const scoreHelpers = ['parseMatchUpFormat', 'stringifyMatchUpFormat'] as const;

export const retiredScorePositionalMethods = [...scoreQuery, ...scoreMutate, ...scoreHelpers, 'pointParser'] as const;

export const scoreRetirements = {
  methods: retiredScorePositionalMethods,
  query: scoreQuery,
  mutate: scoreMutate,
  helpers: scoreHelpers,
} as const;
