export const retiredParticipantQueries = [
  'getParticipantTimeItem',
  'getPresenceExpectation',
  'getPresenceRules',
  'getScaleValues',
  'validateLineUp',
  'validatePresenceAttribution',
] as const;

export const participantRetirements = { methods: retiredParticipantQueries, query: retiredParticipantQueries } as const;
