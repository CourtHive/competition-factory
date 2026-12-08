import { findMatchupFormatAverageTimes, findMatchupFormatRecoveryTimes } from '@Acquire/findMatchUpFormatTimes';
import { describe, expect, it } from 'vitest';

describe('format timing lookups', () => {
  it('match a format written in an equivalent spelling', () => {
    const matchUpAverageTimes = [{ matchUpFormatCodes: ['SET3-S:6/TB7-F:6/TB7'], averageTimes: { minutes: 90 } }];
    expect(findMatchupFormatAverageTimes({ matchUpAverageTimes, matchUpFormat: 'SET3-S:6/TB7' })).toEqual({
      minutes: 90,
    });
    const matchUpRecoveryTimes = [{ matchUpFormatCodes: ['SET3-S:6/TB7@6'], recoveryTimes: { minutes: 30 } }];
    expect(findMatchupFormatRecoveryTimes({ matchUpRecoveryTimes, matchUpFormat: 'SET3-S:6/TB7' })).toEqual({
      minutes: 30,
    });
  });

  it('give a format-specific recovery rule precedence over a minutes-range rule listed before it', () => {
    const matchUpRecoveryTimes = [
      { averageTimes: { greaterThan: 60, lessThan: 120 }, recoveryTimes: { minutes: 60 } },
      { matchUpFormatCodes: ['SET3-S:6/TB7'], recoveryTimes: { minutes: 30 } },
    ];
    const recovery = findMatchupFormatRecoveryTimes({
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpRecoveryTimes,
      averageMinutes: 90,
    });
    expect(recovery).toEqual({ minutes: 30 });
    // a format no rule names still takes the range rule
    expect(
      findMatchupFormatRecoveryTimes({ matchUpRecoveryTimes, averageMinutes: 90, matchUpFormat: 'SET1-S:6/TB7' }),
    ).toEqual({ minutes: 60 });
  });
});
