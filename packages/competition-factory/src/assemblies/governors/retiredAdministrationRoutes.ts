// Former governor placements that report a named removal when the owner is imported into an engine.
const ladderQuery = ['getLadderMovement'] as const;
const ladderMutate = ['refreshLadderRatings'] as const;
export const retiredLadderRoutes = {
  methods: [...ladderQuery, ...ladderMutate],
  query: ladderQuery,
  mutate: ladderMutate,
} as const;

export const retiredQueryRoutes = {
  methods: ['getAllowedDrawTypes', 'getTournamentTimeItem', 'publicFindVenue'],
} as const;

const scheduleMutate = ['validateScheduleScenario'] as const;
export const retiredScheduleRoutes = { methods: scheduleMutate, mutate: scheduleMutate } as const;

const tieFormatMutate = ['removeOrphanedTieFormats'] as const;
export const retiredTieFormatRoutes = { methods: tieFormatMutate, mutate: tieFormatMutate } as const;

const tournamentQuery = ['getAllowedDrawTypes', 'getTournamentTimeItem'] as const;
const tournamentMutate = ['addNotes', 'removeNotes'] as const;
export const retiredTournamentRoutes = {
  methods: [...tournamentQuery, ...tournamentMutate],
  query: tournamentQuery,
  mutate: tournamentMutate,
} as const;

const venueQuery = ['publicFindVenue'] as const;
export const retiredVenueRoutes = { methods: venueQuery, query: venueQuery } as const;

export type RetiredAdministrationMethod = (
  | typeof retiredLadderRoutes
  | typeof retiredQueryRoutes
  | typeof retiredScheduleRoutes
  | typeof retiredTieFormatRoutes
  | typeof retiredTournamentRoutes
  | typeof retiredVenueRoutes
)['methods'][number];
