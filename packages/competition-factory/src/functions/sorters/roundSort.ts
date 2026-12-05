import drawDefinitionConstants from '@Constants/drawDefinitionConstants';

const { stageOrder }: { stageOrder: Readonly<Partial<Record<string, number>>> } = drawDefinitionConstants;
// Sort rounds by order in which they will be played
export function roundSort(a, b) {
  return (
    // TODO(B10): Scheduling rounds for an event with no name throws here during comparison.
    a.eventName.localeCompare(b.eventName) ||
    a.eventId.localeCompare(b.eventId) ||
    (stageOrder[a?.stage] || 0) - (stageOrder[b?.stage] || 0) ||
    b.matchUpsCount - a.matchUpsCount ||
    // TODO(B10): Comparing the composite strings places round ten before round two when their counts match.
    `${a.stageSequence}-${a.roundNumber}-${a.minFinishingSum}`.localeCompare(
      `${b.stageSequence}-${b.roundNumber}-${b.minFinishingSum}`,
    )
  );
}
