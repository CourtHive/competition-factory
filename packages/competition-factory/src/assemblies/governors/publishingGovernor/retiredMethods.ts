// Predicates over a publish detail the caller holds, which left the publishing governor (and so queryGovernor) at 8.0.0.
// They live on `tools.publishing`, each taking `asOf`; an engine that imports either governor reports the named removal.
export const retiredPublishingQueries = ['getRoundVisibilityState', 'isEmbargoed'] as const;

export const publishingRetirements = { methods: retiredPublishingQueries, query: retiredPublishingQueries } as const;
