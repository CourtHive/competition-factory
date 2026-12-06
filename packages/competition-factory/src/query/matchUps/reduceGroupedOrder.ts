import { chunkArray } from '@Tools/arrays';

export function reduceGroupedOrder({
  groupedOrder,
  roundPositionsCount,
}: {
  groupedOrder?: number[];
  roundPositionsCount: number;
}) {
  if (!groupedOrder || groupedOrder?.length <= roundPositionsCount) {
    return groupedOrder;
  }

  const groupChunks = chunkArray(groupedOrder, groupedOrder.length / roundPositionsCount);

  // each chunk is ranked by its sum; equal sums (1+4 and 2+3) are told apart by the chunk's lowest group, then its
  // place, so every chunk gets its own position
  const ranked = groupChunks
    .map((chunk, index) => ({ index, sum: chunk.reduce((a: number, b: number) => a + b), lowest: Math.min(...chunk) }))
    .sort((a, b) => a.sum - b.sum || a.lowest - b.lowest || a.index - b.index);
  const positions: number[] = [];
  ranked.forEach(({ index }, rank) => (positions[index] = rank + 1));
  return positions;
}
