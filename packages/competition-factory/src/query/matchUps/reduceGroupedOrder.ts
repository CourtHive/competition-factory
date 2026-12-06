import { numericSort } from '@Tools/sorting';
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

  const chunkValues = groupChunks.map((chunk) => chunk.reduce((a: number, b: number) => a + b));
  const sortedChunks = chunkValues.slice().sort(numericSort); // make a copy of the values to avoid mutating the original

  // TODO(B10): Equal chunk sums in [1, 4, 2, 3] assign both reduced groups to position 1.
  return chunkValues.map((chunkValue) => sortedChunks.indexOf(chunkValue) + 1);
}
