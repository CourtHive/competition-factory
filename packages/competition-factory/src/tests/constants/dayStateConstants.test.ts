import * as constants from '@Constants/index';
import * as factory from '../../index';
import { expect, it } from 'vitest';

// `availabilityConstants`, the deprecated alias of `dayStateConstants`, is removed in 8.0.0
it('exports dayStateConstants and no longer the availabilityConstants alias', () => {
  expect(constants.dayStateConstants.AVAILABLE).toEqual('AVAILABLE');
  expect(factory.dayStateConstants).toBe(constants.dayStateConstants);
  expect('availabilityConstants' in constants).toEqual(false);
  expect('availabilityConstants' in factory).toEqual(false);
});
