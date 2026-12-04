export const retiredEntryQueries = ['getEntryFeeRange', 'isIndeterminateFee', 'resolveEntryFee'] as const;

export const entryRetirements = { methods: retiredEntryQueries, query: retiredEntryQueries } as const;
