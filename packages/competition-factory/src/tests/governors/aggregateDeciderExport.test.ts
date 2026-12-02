import { describe, expect, it } from 'vitest';
import * as factory from '../../index';
import { tools } from '../../index';

/**
 * The aggregate decider's set number is public, so a consumer that picks a set's
 * format — courthive-components' score entry, first of all — reads the rule from the factory instead
 * of keeping a copy. An aggregate format's sudden-death decider (`-F:TB1`) is set N + 1, never one of
 * the N; every other format keeps its own reading of which set is the final one.
 */
describe('the aggregate decider rule is exported', () => {
  const parsed = (code: string) => tools.formats.parse(code);

  it('names set N + 1 for an aggregate exactly format, and nothing otherwise', () => {
    expect(tools.formats.aggregateDeciderSetNumber(parsed('SET3XA-S:T10-F:TB1'))).toEqual(4);
    expect(tools.formats.aggregateDeciderSetNumber(parsed('SET7XA-S:T10P'))).toEqual(8);
    expect(tools.formats.aggregateDeciderSetNumber(parsed('SET3X-S:T10'))).toBeUndefined();
    expect(tools.formats.aggregateDeciderSetNumber(parsed('SET3-S:6/TB7-F:TB10'))).toBeUndefined();
  });

  it('lets the final-set format govern the decider alone in an aggregate format, and defers otherwise', () => {
    const aggregate = parsed('SET3XA-S:T10-F:TB1');
    expect(tools.formats.finalSetGoverns(aggregate, 3, true)).toEqual(false);
    expect(tools.formats.finalSetGoverns(aggregate, 4, false)).toEqual(true);
    const bestOf = parsed('SET3-S:6/TB7-F:TB10');
    expect(tools.formats.finalSetGoverns(bestOf, 3, true)).toEqual(true);
    expect(tools.formats.finalSetGoverns(bestOf, 2, false)).toEqual(false);
  });

  it('is reachable through tools.formats alone: the governor and its matchUpFormatCode alias are retired', () => {
    expect(typeof tools.formats.aggregateDeciderSetNumber).toBe('function');
    expect(typeof tools.formats.finalSetGoverns).toBe('function');
    expect(factory).not.toHaveProperty('matchUpFormatCode');
    expect(factory).not.toHaveProperty('matchUpFormatGovernor');
    expect(factory.governors).not.toHaveProperty('matchUpFormatGovernor');
  });
});
