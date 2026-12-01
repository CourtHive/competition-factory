export const retiredEventQueries = ['getEligibleEvents', 'getEventCompleteness'] as const;
export const retiredEventMutations = ['removeScaleValues', 'validateCategory'] as const;

export const eventRetirements = {
  methods: [...retiredEventQueries, ...retiredEventMutations],
  query: retiredEventQueries,
  mutate: retiredEventMutations,
} as const;
