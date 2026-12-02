// Draw-type predicates over a drawType the caller holds, which left the draws governor (and so queryGovernor) at 8.0.0.
// They live on `tools.draws`; an engine that imports either governor reports the named removal.
export const retiredDrawTypePredicates = ['isAdHocType', 'isLadder'] as const;

export const drawRetirements = { methods: retiredDrawTypePredicates, query: retiredDrawTypePredicates } as const;
