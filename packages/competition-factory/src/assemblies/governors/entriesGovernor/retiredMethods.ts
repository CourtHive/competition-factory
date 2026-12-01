export const retiredEntryQueries = [
  'getEffectiveRegistrationProfile',
  'getEntryFeeRange',
  'getEventEntryFees',
  'isIndeterminateFee',
  'resolveEntryFee',
] as const;

export const entryRetirements = { methods: retiredEntryQueries, query: retiredEntryQueries } as const;
