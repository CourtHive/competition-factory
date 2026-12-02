import { describe, expect, it } from 'vitest';
import * as factory from '../../index';

/**
 * `utilities` was the deprecated alias of `tools` (`export * as utilities` beside `export * as tools`). 8.0.0 removes
 * it from the package root; `tools` is the one name for the stateless functions, and nothing else changes.
 */
describe('the root exports', () => {
  it('no longer carry the utilities alias', () => {
    expect(factory).not.toHaveProperty('utilities');
    expect(Object.keys(factory)).not.toContain('utilities');
  });

  it('keep tools, with what utilities used to hold', () => {
    expect(typeof factory.tools.unique).toBe('function');
    expect(factory.tools.unique([1, 1, 2])).toEqual([1, 2]);
    expect(typeof factory.tools.scoring.validateMatchUpScore).toBe('function');
  });
});
