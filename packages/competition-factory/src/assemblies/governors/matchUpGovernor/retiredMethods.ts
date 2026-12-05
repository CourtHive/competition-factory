export const retiredMatchUpQueries = [
  'calculateMatchUpMargin',
  'getMatchUpRatingDelta',
  'getMatchUpType',
  'participantScheduledMatchUps',
  'predictMatchUpCompetitiveBands',
  'validMatchUp',
  'validMatchUps',
] as const;

export const matchUpRetirements = { methods: retiredMatchUpQueries, query: retiredMatchUpQueries } as const;
