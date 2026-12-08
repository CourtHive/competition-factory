import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

describe('JSON2CSV sortOrder', () => {
  const columns = Array.from({ length: 40 }, (_, index) => `c${index}`);
  const row = Object.fromEntries(columns.map((column) => [column, 1]));

  it('leads with the named columns and keeps the others in the order they were found', () => {
    expect(tools.JSON2CSV([{ a: 1, b: 2, c: 3, d: 4 }], { sortOrder: ['c'], onlyHeaderRow: true })).toEqual([
      ['c', 'a', 'b', 'd'],
    ]);
    expect(tools.JSON2CSV([{ a: 1, b: 2, c: 3, d: 4 }], { sortOrder: ['d', 'b'], includeHeaderRow: false })).toEqual(
      '"4","2","1","3"',
    );

    const sortOrder = ['c30', 'c2', 'c17'];
    const others = columns.filter((column) => !sortOrder.includes(column));
    expect(tools.JSON2CSV([row], { sortOrder, onlyHeaderRow: true })).toEqual([[...sortOrder, ...others]]);
  });

  it('ignores a named column no row has, and orders nothing when it names none', () => {
    expect(tools.JSON2CSV([row], { sortOrder: ['missing', 'c5'], onlyHeaderRow: true })).toEqual([
      ['c5', ...columns.filter((column) => column !== 'c5')],
    ]);
    expect(tools.JSON2CSV([row], { sortOrder: [], onlyHeaderRow: true })).toEqual([columns]);
  });

  it('refuses a sortOrder that is not a list, as it refuses the other malformed options', () => {
    // a caller without the types: an object threw, and text was matched as a substring of itself
    const untyped = tools.JSON2CSV as (rows: unknown, config: unknown) => unknown;
    expect(untyped([{ a: 1 }], { sortOrder: {} })).toEqual({ error: INVALID_VALUES });
    expect(untyped([{ a: 1, ab: 2 }], { sortOrder: 'ab' })).toEqual({ error: INVALID_VALUES });
  });
});

describe('JSON2CSV rows', () => {
  it('writes no row for a member that is not an object, as it writes none for a missing one', () => {
    const members = [{ a: 1 }, 5, 'text', true, null, undefined, 0, { a: 2 }];
    expect(tools.JSON2CSV(members)).toEqual('"a"\r\n"1"\r\n"2"');
    expect(tools.JSON2CSV(members, { returnTransformedJSON: true })).toEqual([{ a: '"1"' }, { a: '"2"' }]);
  });

  it('does not read a column named "undefined" for a transform none of whose accessors has a value', () => {
    const result = tools.JSON2CSV([{ undefined: 'stray', first: '' }], {
      columnTransform: { name: ['first', 'last'] },
      columnAccessors: ['name'],
      returnTransformedJSON: true,
      delimiter: '',
    });
    expect(result).toEqual([{ name: '' }]);
  });
});
