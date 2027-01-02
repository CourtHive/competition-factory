import { expect } from 'vitest';
import { stored } from './clearRecord';

export function expectNoScore(matchUpId: string) {
  const empty = { scoreStringSide1: '', scoreStringSide2: '', sets: [] };
  expect({ ...empty, ...stored(matchUpId).score }).toStrictEqual(empty);
}

export function expectPlainSuccess(result: object) {
  expect({ context: {}, ...result }).toStrictEqual({ success: true, context: {} });
}
