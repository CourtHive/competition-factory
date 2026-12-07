import drawDefinitionConstants from '@Constants/drawDefinitionConstants';

const { stageOrder }: { stageOrder: Readonly<Partial<Record<string, number>>> } = drawDefinitionConstants;
// Sort rounds by order in which they will be played
export function roundSort(a, b) {
  return (
    // eventName is optional on an event
    (a.eventName ?? '').localeCompare(b.eventName ?? '') ||
    a.eventId.localeCompare(b.eventId) ||
    (stageOrder[a?.stage] || 0) - (stageOrder[b?.stage] || 0) ||
    b.matchUpsCount - a.matchUpsCount ||
    // numeric comparisons: as strings, round 10 sorts before round 2
    (a.stageSequence ?? 0) - (b.stageSequence ?? 0) ||
    (a.roundNumber ?? 0) - (b.roundNumber ?? 0) ||
    (a.minFinishingSum ?? 0) - (b.minFinishingSum ?? 0)
  );
}
