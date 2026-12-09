import { expect, test } from 'vitest';

// constants
import errorConditionConstants, { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';

test('the invalid drawPosition error is spelled correctly', () => {
  expect(INVALID_DRAW_POSITION.message).toEqual('Invalid drawPosition');
  const misspelled = Object.values(errorConditionConstants).filter(({ message }) => /invlid/i.test(message));
  expect(misspelled).toEqual([]);
});
