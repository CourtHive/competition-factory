import { inDraftWrites } from '@Global/state/withDraftWrites';

let count = 0;

/**
 * The player and the hoisted mock count direct uses of the v1 writer.
 * The whole-call recorder runs the writer on a private draft.
 */
export const v1Writes = {
  get count() {
    return count;
  },
  set count(value: number) {
    if (!inDraftWrites()) count = value;
  },
};
