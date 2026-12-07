import { coerceEven, convertRange, fixedDecimals, safePct } from '@Tools/math';
import { getMissingSequenceNumbers, inPlaceSubSort } from '@Tools/arrays';
import * as tools from '@Assemblies/tools';
import { describe, expect, it } from 'vitest';

describe('fixedDecimals rounds once', () => {
  it('does not carry a rounding at the third decimal into the second', () => {
    expect(fixedDecimals(1.2349, 2)).toBe(1.23);
    expect(fixedDecimals(-1.2349, 2)).toBe(-1.23);
  });

  it('keeps decimals beyond the third when asked for them', () => {
    expect(fixedDecimals(1.2345, 4)).toBe(1.2345);
    expect(fixedDecimals(0.00012, 5)).toBe(0.00012);
  });

  it('rounds decimal halves up despite binary representation', () => {
    expect(fixedDecimals(1.005, 2)).toBe(1.01);
    expect(fixedDecimals(1.125, 2)).toBe(1.13);
    expect(fixedDecimals(2.5, 0)).toBe(3);
  });
});

describe('safePct', () => {
  it('returns 0 when the percentage rounds to 0', () => {
    expect(safePct(1, 300)).toBe(0);
    expect(safePct(1, 1000)).toBe(0);
  });

  it('still returns the ratio when rounding is not requested', () => {
    expect(safePct(1, 300, false)).toBeCloseTo(0.003333, 6);
  });
});

describe('subSort and inPlaceSubSort keep elements whole', () => {
  const byFirst = (a: number[], b: number[]) => a[0] - b[0];

  it('returns pairs, not their elements', () => {
    const pairs = [
      [2, 'b'],
      [1, 'a'],
    ] as unknown as number[][];
    expect(tools.subSort(pairs, 0, 2, byFirst)).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
    expect(pairs).toEqual([
      [2, 'b'],
      [1, 'a'],
    ]);
  });

  it('sorts pairs in place without flattening them', () => {
    const pairs = [
      [9, 9],
      [3, 4],
      [1, 2],
    ];
    const result = inPlaceSubSort(pairs, 1, 2, byFirst);
    expect(result).toBe(pairs);
    expect(pairs).toEqual([
      [9, 9],
      [1, 2],
      [3, 4],
    ]);
  });
});

describe('unique, occurrences and getMissingSequenceNumbers compare values strictly', () => {
  it('keeps one NaN', () => {
    const result = tools.unique([1, Number.NaN, 2, Number.NaN]);
    expect(result).toHaveLength(3);
    expect(result.filter((value) => Number.isNaN(value))).toHaveLength(1);
  });

  it('keeps the existing order of the last occurrence of each value', () => {
    expect(tools.unique([1, 2, 1, 3, 2])).toEqual([1, 3, 2]);
  });

  it('counts the number 1 and the string "1" separately', () => {
    expect(tools.occurrences('1', [1, '1'])).toBe(1);
    expect(tools.occurrences(1, [1, '1', 1])).toBe(2);
    expect(tools.occurrences(Number.NaN, [Number.NaN, 1])).toBe(1);
  });

  it('counts objects by identity', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    expect(tools.occurrences(a, [a, b, a])).toBe(2);
  });

  it('reads numeric strings as their numbers when finding gaps', () => {
    expect(getMissingSequenceNumbers(['1', '3'])).toEqual([2]);
    expect(getMissingSequenceNumbers([1, '3', 5])).toEqual([2, 4]);
  });
});

describe('isPowerOf2 and coerceEven', () => {
  it('rejects fractional values', () => {
    expect(tools.isPowerOf2(4.25)).toBe(false);
    expect(tools.isPowerOf2(2.5)).toBe(false);
    expect(tools.isPowerOf2(4)).toBe(true);
    expect(tools.isPowerOf2('8')).toBe(true);
  });

  it('finds the next power of 2 above a fractional value', () => {
    expect(tools.nextPowerOf2(4.25)).toBe(8);
    expect(tools.nextPowerOf2(0.5)).toBe(1);
    expect(tools.nextPowerOf2(Infinity)).toBe(false);
  });

  it('coerces -1 to an even value', () => {
    expect(coerceEven(-1)).toBe(0);
    expect(coerceEven(-3)).toBe(-2);
  });
});

describe('convertRange', () => {
  it('maps a zero-width source range to the target floor rather than NaN', () => {
    const result = convertRange({ value: 5, sourceRange: [5, 5], targetRange: [0, 3000] });
    expect(result).toBe(0);
    expect(convertRange({ value: 7, sourceRange: [5, 5], targetRange: [0, 3000] })).toBe(0);
  });

  it('returns 0 without a target range, as without a source range', () => {
    expect(convertRange({ value: 5, sourceRange: [1, 10], targetRange: undefined })).toBe(0);
    expect(convertRange({ value: 5, sourceRange: [1, 10], targetRange: [1] })).toBe(0);
  });

  it('never maps below the target floor', () => {
    expect(convertRange({ value: 0, sourceRange: [1, 40], targetRange: [0, 3000] })).toBe(0);
    expect(convertRange({ value: 1, sourceRange: [1, 40], targetRange: [0, 3000] })).toBe(0);
  });

  it('maps in-range values linearly as before', () => {
    expect(convertRange({ value: 20, sourceRange: [0, 40], targetRange: [0, 3000] })).toBe(1500);
  });
});

describe('isNumeric, allNumeric and noNumeric', () => {
  it('rejects a label with a numeric prefix', () => {
    expect(tools.isNumeric('12th')).toBe(false);
    expect(tools.isNumeric('1,000')).toBe(false);
    expect(tools.allNumeric(['12th', 3])).toBe(false);
    expect(tools.noNumeric(['12th', '3rd'])).toBe(true);
  });

  it('still accepts numbers and complete numeric strings', () => {
    expect(tools.isNumeric(0)).toBe(true);
    expect(tools.isNumeric(' 12 ')).toBe(true);
    expect(tools.isNumeric('-3.5')).toBe(true);
    expect(tools.isNumeric('1e3')).toBe(true);
    expect(tools.isNumeric('')).toBe(false);
    expect(tools.isNumeric(null)).toBe(false);
    expect(tools.isNumeric(Number.NaN)).toBe(false);
    expect(tools.allNumeric([1, '2', 3.5])).toBe(true);
    expect(tools.noNumeric(['abc', '1'])).toBe(false);
  });
});
