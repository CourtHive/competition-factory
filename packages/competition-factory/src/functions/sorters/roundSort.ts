import drawDefinitionConstants from '@Constants/drawDefinitionConstants';

const { stageOrder }: { stageOrder: Readonly<Partial<Record<string, number>>> } = drawDefinitionConstants;
/** The fields the sort reads: a round as `getRounds` builds it, with a `stage` a caller's `context` may add. */
type RoundSortKeys = {
  eventName?: string;
  eventId: string;
  stage?: string | null;
  matchUpsCount?: number;
  stageSequence?: number;
  roundNumber?: number;
  minFinishingSum?: number;
};

// Sort rounds by order in which they will be played
export function roundSort(a: RoundSortKeys, b: RoundSortKeys): number {
  return (
    // eventName is optional on an event
    (a.eventName ?? '').localeCompare(b.eventName ?? '') ||
    a.eventId.localeCompare(b.eventId) ||
    ((a?.stage && stageOrder[a.stage]) || 0) - ((b?.stage && stageOrder[b.stage]) || 0) ||
    // a missing count is NaN, which falls through to the next key, as arithmetic on undefined did
    (b.matchUpsCount ?? NaN) - (a.matchUpsCount ?? NaN) ||
    // numeric comparisons: as strings, round 10 sorts before round 2
    (a.stageSequence ?? 0) - (b.stageSequence ?? 0) ||
    (a.roundNumber ?? 0) - (b.roundNumber ?? 0) ||
    (a.minFinishingSum ?? 0) - (b.minFinishingSum ?? 0)
  );
}
