import { deepMerge } from '@Tools/deepMerge';
import { expect, it } from 'vitest';

// deepMerge is internal (the policy composer and mergeParticipants use it), so it is exercised directly
it('merges nothing into nothing without throwing', () => {
  expect(deepMerge(null, null)).toEqual(null);
  expect(deepMerge(null, undefined)).toEqual(null);
  expect(deepMerge(undefined, null)).toEqual(undefined);
  expect(deepMerge(null, { a: 1 })).toEqual({ a: 1 });
  expect(deepMerge({ a: 1 }, null)).toEqual({ a: 1 });
  // a null member defers to the other side, as it always did
  expect(deepMerge({ a: null, b: 1 }, { a: 2, b: null })).toEqual({ a: 2, b: 1 });
});
