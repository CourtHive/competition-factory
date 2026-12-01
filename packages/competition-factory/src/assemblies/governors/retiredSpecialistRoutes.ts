// Former governor placements that report a named removal when the owner is imported into an engine.
const officiatingQuery = ['queryOfficialRecord', 'validateOfficiatingStatusTransition'] as const;
export const retiredOfficiatingRoutes = { methods: officiatingQuery, query: officiatingQuery } as const;

const sanctioningQuery = ['querySanctioningRecord', 'validateStatusTransition'] as const;
export const retiredSanctioningRoutes = { methods: sanctioningQuery, query: sanctioningQuery } as const;

export type RetiredSpecialistMethod = (
  typeof retiredOfficiatingRoutes | typeof retiredSanctioningRoutes
)['methods'][number];
