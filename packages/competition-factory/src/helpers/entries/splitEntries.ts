import { chunkArray, chunkByNth, generateRange } from '@Tools/arrays';

// constants
import { SPLIT_SHUTTLE, SPLIT_WATERFALL } from '@Constants/flightConstants';

type SplitEntriesArgs<T> = {
  /** the most each group may hold; without it, every group may hold any number */
  capacities?: number[];
  splitMethod?: string;
  groupsCount: number;
  entries: T[];
};

/**
 * Splits ordered entries into groups, as flights are split:
 * - SPLIT_WATERFALL: 1,2,3,4,1,2,3,4,...
 * - SPLIT_SHUTTLE: 1,2,3,4,4,3,2,1,1,2,3,4,...
 * - anything else (SPLIT_LEVEL_BASED): even consecutive chunks, filled in order; six entries across four groups are
 *   2, 2, 2 and 0, since balancing would leave a group of one, which cannot be played.
 *
 * With `capacities`, a full group is passed over, and the level-based chunks are as even as the capacities allow.
 * Entries beyond the groups' combined capacity are returned as `overflow`.
 */
export function splitEntries<T>({ entries, groupsCount, splitMethod, capacities }: SplitEntriesArgs<T>): {
  groups: T[][];
  overflow: T[];
} {
  if (!capacities) {
    if (splitMethod === SPLIT_WATERFALL) return { groups: chunkByNth(entries, groupsCount), overflow: [] };
    if (splitMethod === SPLIT_SHUTTLE) return { groups: chunkByNth(entries, groupsCount, true), overflow: [] };
    const chunkSize = Math.ceil(entries.length / groupsCount);
    return { groups: chunkArray(entries, chunkSize) as T[][], overflow: [] };
  }

  const totalCapacity = capacities.reduce((sum, capacity) => sum + capacity, 0);
  const placed = entries.slice(0, totalCapacity);
  const overflow = entries.slice(totalCapacity);
  const groups: T[][] = generateRange(0, groupsCount).map(() => []);

  if (splitMethod === SPLIT_WATERFALL || splitMethod === SPLIT_SHUTTLE) {
    let step = 0;
    for (const entry of placed) {
      // the next group in the pattern that has room; the room left guarantees one
      for (;;) {
        const pass = Math.floor(step / groupsCount);
        const index = step % groupsCount;
        const groupIndex = splitMethod === SPLIT_SHUTTLE && pass % 2 ? groupsCount - 1 - index : index;
        step += 1;
        if (groups[groupIndex].length < capacities[groupIndex]) {
          groups[groupIndex].push(entry);
          break;
        }
      }
    }
    return { groups, overflow };
  }

  // level based: quotas as even as the capacities allow, then consecutive chunks of those sizes
  const quotas = capacities.map(() => 0);
  let remaining = placed.length;
  while (remaining > 0) {
    for (let index = 0; index < groupsCount && remaining > 0; index++) {
      if (quotas[index] < capacities[index]) {
        quotas[index] += 1;
        remaining -= 1;
      }
    }
  }
  let offset = 0;
  quotas.forEach((quota, index) => {
    groups[index] = placed.slice(offset, offset + quota);
    offset += quota;
  });
  return { groups, overflow };
}
