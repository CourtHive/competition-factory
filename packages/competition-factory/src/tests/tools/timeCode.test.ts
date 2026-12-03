import { generateTimeCode } from '@Tools/timeCode';
import { describe, expect, test } from 'vitest';

const AS_OF = new Date('2026-12-02T12:00:00Z');

describe('generateTimeCode', () => {
  test('generates 6-character uppercase code', () => {
    const code = generateTimeCode(undefined, AS_OF);
    expect(code).toHaveLength(6);
    expect(code).toEqual(code.toUpperCase());
  });

  test('generates different codes with different indexes', () => {
    const code1 = generateTimeCode(0, AS_OF);
    const code2 = generateTimeCode(1, AS_OF);
    const code3 = generateTimeCode(2, AS_OF);

    // All should be valid
    expect(code1).toHaveLength(6);
    expect(code2).toHaveLength(6);
    expect(code3).toHaveLength(6);

    // They should be different
    expect(code1).not.toEqual(code2);
    expect(code2).not.toEqual(code3);
  });

  test('handles default index of 0', () => {
    const code1 = generateTimeCode(undefined, AS_OF);
    const code2 = generateTimeCode(0, AS_OF);

    // Should produce same or very similar codes (within same second)
    expect(code1).toHaveLength(6);
    expect(code2).toHaveLength(6);
  });

  test('handles negative indexes', () => {
    const code = generateTimeCode(-1, AS_OF);
    expect(code).toHaveLength(6);
    expect(code).toEqual(code.toUpperCase());
  });

  test('handles large indexes', () => {
    const code = generateTimeCode(1000, AS_OF);
    expect(code).toHaveLength(6);
    expect(code).toEqual(code.toUpperCase());
  });

  test('handles invalid inputs gracefully', () => {
    // NaN should default to 0
    const code1 = generateTimeCode(Number.NaN, AS_OF);
    expect(code1).toHaveLength(6);

    // Non-number should default to 0
    const code2 = generateTimeCode('invalid' as any, AS_OF);
    expect(code2).toHaveLength(6);

    // Undefined should default to 0
    const code3 = generateTimeCode(undefined, AS_OF);
    expect(code3).toHaveLength(6);
  });

  test('uses base36 encoding (0-9 and A-Z)', () => {
    const code = generateTimeCode(undefined, AS_OF);
    const validChars = /^[0-9A-Z]{6}$/;
    expect(code).toMatch(validChars);
  });

  test('generates unique codes over time', () => {
    const codes = new Set();
    for (let i = 0; i < 100; i++) {
      codes.add(generateTimeCode(i, AS_OF));
    }

    // Should have generated many unique codes
    expect(codes.size).toBeGreaterThan(90);
  });
});
