import { getMaxAllowedScore, getSetWinner, isSetComplete, overtimePhaseOf } from '../../scoreEntryState';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { describe, expect, it } from 'vitest';

// constants and types
import type { MatchUpConfig } from '../../scoreEntryState';

const config = (matchUpFormat: string) => parse(matchUpFormat) as MatchUpConfig;
const scores = (side1: number, side2: number) => ({ side1, side2 });

describe('the highest score a side may enter', () => {
  it.each([
    ['no opponent score yet', 'SET3-S:6/TB7', 0, 7],
    ['four games against', 'SET3-S:6/TB7', 4, 6],
    ['five games against', 'SET3-S:6/TB7', 5, 7],
    ['a timed set has none', 'SET3-S:T20', 9, Infinity],
    ['a match tiebreak, three points against', 'SET1-S:TB10', 3, 10],
    ['a match tiebreak past its target', 'SET1-S:TB10', 11, 13],
    ['an advantage set, level at eight', 'SET3-S:6', 8, 10],
    ['an advantage set, two against', 'SET3-S:6', 2, 6],
  ])('%s', (_name, format, against, highest) => {
    expect(getMaxAllowedScore(0, 1, scores(0, against), config(format))).toBe(highest);
    expect(getMaxAllowedScore(0, 2, scores(against, 0), config(format))).toBe(highest);
  });
});

describe('whether a set is complete, and who won it', () => {
  it.each<[string, string, { side1: number; side2: number; tiebreak?: number }, boolean, 1 | 2 | undefined]>([
    ['6-4', 'SET3-S:6/TB7', scores(6, 4), true, 1],
    ['5-4', 'SET3-S:6/TB7', scores(5, 4), false, undefined],
    ['7-6(3), the points of the loser given', 'SET3-S:6/TB7', { ...scores(7, 6), tiebreak: 3 }, true, 1],
    ['6-7(8), past the tiebreak target', 'SET3-S:6/TB7', { ...scores(6, 7), tiebreak: 8 }, true, 2],
  ])('%s', (_name, format, set, complete, winner) => {
    expect(isSetComplete(0, set, config(format))).toBe(complete);
    expect(getSetWinner(0, set, config(format))).toBe(winner);
  });

  it('completes a match tiebreak by its points', () => {
    const format = config('SET1-S:TB10');
    expect(isSetComplete(0, scores(10, 7), format)).toBe(true);
    expect(isSetComplete(0, scores(10, 9), format)).toBe(false);
    expect(isSetComplete(0, scores(11, 13), format)).toBe(true);
  });

  it('keeps a level timed set open only where a tiebreak decides it', () => {
    expect(isSetComplete(0, scores(5, 5), config('SET3-S:T20'))).toBe(true);
    expect(isSetComplete(0, scores(5, 5), config('SET3-S:T20/TB7'))).toBe(false);
  });
});

describe('where a set falls in an overtime format', () => {
  it.each([
    ['HAL2XA-S:T45P-O:2X/T15P-F:SO5', 2, { phase: 'REGULATION' }],
    ['HAL2XA-S:T45P-O:2X/T15P-F:SO5', 3, { phase: 'OVERTIME', period: 1 }],
    ['HAL2XA-S:T45P-O:2X/T15P-F:SO5', 4, { phase: 'OVERTIME', period: 2 }],
    ['HAL2XA-S:T45P-O:2X/T15P-F:SO5', 5, { phase: 'DECIDER', shootout: true }],
    ['PER3XA-S:T20P-O:1SD/T5P-F:TB1', 5, { phase: 'DECIDER', shootout: false }],
    ['QTR4XA-S:T12P-O:U/T5P', 9, { phase: 'OVERTIME', period: 5 }],
    ['SET3-S:6/TB7', 1, undefined],
  ])('%s, set %i', (format, setNumber, phase) => {
    expect(overtimePhaseOf(format, setNumber)).toEqual(phase);
  });

  it('leaves a match tiebreak open until both sides have points', () => {
    const unfinished = { side1: 10, side2: undefined as unknown as number };
    expect(isSetComplete(0, unfinished, config('SET1-S:TB10'))).toBe(false);
  });
});
