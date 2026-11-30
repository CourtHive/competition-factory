// Engine bundles install their configured copy accessor and opt-in log. An isolated import needs neither.
export const finishingRoundRuntime: {
  matchUpsCount: (round: { matchUpsCount: number }) => number;
  logger?: () => ((entry: unknown) => void) | undefined;
} = { matchUpsCount: (round) => round.matchUpsCount };
