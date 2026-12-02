/**
 * v4.0 Tests - addPoint
 */

import { addPoint, getScore } from '@Assemblies/governors/scoreGovernor';
import { createMatchUp } from '@Scoring/v1/createMatchUp';
import { describe, test, expect } from 'vitest';

// constants
import { IN_PROGRESS, COMPLETED } from '@Constants/matchUpStatusConstants';

describe('addPoint', () => {
  test('should add a point to a new match', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    matchUp = addPoint(matchUp, { winner: 0 });

    const score = getScore(matchUp);
    expect(score.points).toEqual([1, 0]);
    expect(score.games).toEqual([0, 0]);
    expect(matchUp.matchUpStatus).toBe(IN_PROGRESS);
  });

  test('returns a new matchUp and leaves the one given unchanged (8.0.0)', () => {
    const original = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });
    const snapshot = structuredClone(original);
    const updated = addPoint(original, { winner: 0 });

    expect(updated).not.toBe(original);
    expect(original).toEqual(snapshot);
    expect(updated.history?.points.length).toBe(1);
    expect(updated.matchUpStatus).toBe(IN_PROGRESS);

    // a later point leaves the earlier result unchanged too
    const next = addPoint(updated, { winner: 1 });
    expect(updated.history?.points.length).toBe(1);
    expect(next.history?.points.length).toBe(2);
    expect(original).toEqual(snapshot);
  });

  test('should track point history', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    matchUp = addPoint(matchUp, { winner: 0 });
    matchUp = addPoint(matchUp, { winner: 1 });
    matchUp = addPoint(matchUp, { winner: 0 });

    expect(matchUp.history?.points).toHaveLength(3);
    expect(matchUp.history?.points[0].winner).toBe(0);
    expect(matchUp.history?.points[1].winner).toBe(1);
    expect(matchUp.history?.points[2].winner).toBe(0);
  });

  test('should score a complete game', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    // Play 4 points to win game (0-0, 15-0, 30-0, 40-0, game)
    matchUp = addPoint(matchUp, { winner: 0 });
    matchUp = addPoint(matchUp, { winner: 0 });
    matchUp = addPoint(matchUp, { winner: 0 });
    matchUp = addPoint(matchUp, { winner: 0 });

    const score = getScore(matchUp);
    expect(score.games).toEqual([1, 0]);
    expect(score.points).toEqual([0, 0]); // New game started
  });

  test('should handle deuce and advantage', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    // Get to 40-40 (deuce)
    matchUp = addPoint(matchUp, { winner: 0 }); // 15-0
    matchUp = addPoint(matchUp, { winner: 0 }); // 30-0
    matchUp = addPoint(matchUp, { winner: 0 }); // 40-0
    matchUp = addPoint(matchUp, { winner: 1 }); // 40-15
    matchUp = addPoint(matchUp, { winner: 1 }); // 40-30
    matchUp = addPoint(matchUp, { winner: 1 }); // 40-40 (deuce)

    let score = getScore(matchUp);
    expect(score.points).toEqual([3, 3]);
    expect(score.games).toEqual([0, 0]);

    // Advantage player 0
    matchUp = addPoint(matchUp, { winner: 0 });
    score = getScore(matchUp);
    expect(score.points).toEqual([4, 3]);

    // Win game
    matchUp = addPoint(matchUp, { winner: 0 });
    score = getScore(matchUp);
    expect(score.games).toEqual([1, 0]);
  });

  test('should score a complete set', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    // Win 6 games straight (6-0)
    for (let game = 0; game < 6; game++) {
      for (let point = 0; point < 4; point++) {
        matchUp = addPoint(matchUp, { winner: 0 });
      }
    }

    getScore(matchUp);
    expect(matchUp.score.sets).toHaveLength(1);
    expect(matchUp.score.sets[0].winningSide).toBe(1); // Side 1 won
    expect(matchUp.score.sets[0].side1Score).toBe(6);
    expect(matchUp.score.sets[0].side2Score).toBe(0);
  });

  test('should be JSON serializable after adding points', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    matchUp = addPoint(matchUp, { winner: 0 });
    matchUp = addPoint(matchUp, { winner: 1 });

    // Should be able to stringify and parse
    const json = JSON.stringify(matchUp);
    const parsed = JSON.parse(json);

    expect(parsed.history.points).toHaveLength(2);
    expect(parsed.matchUpStatus).toBe(IN_PROGRESS);
  });

  test('should include timestamps', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    matchUp = addPoint(matchUp, { winner: 0 });

    expect(matchUp.history?.points[0].timestamp).toBeDefined();
    expect(new Date(matchUp.history!.points[0].timestamp!).getTime()).toBeLessThanOrEqual(Date.now());
  });

  test('should accept custom point properties', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET3-S:6/TB7' });

    matchUp = addPoint(matchUp, {
      winner: 0,
      server: 0,
      rallyLength: 15,
      timestamp: '2026-01-20T00:00:00.000Z',
    });

    const point = matchUp.history!.points[0];
    expect(point.server).toBe(0);
    expect(point.rallyLength).toBe(15);
    expect(point.timestamp).toBe('2026-01-20T00:00:00.000Z');
  });
});

describe('a completed match takes no more points', () => {
  test('ignores a point after completion: no new set, no history entry, same state', () => {
    let matchUp = createMatchUp({ matchUpFormat: 'SET1-S:TB10' });
    for (let i = 0; i < 10; i++) matchUp = addPoint(matchUp, { winner: 0 });
    expect(matchUp.matchUpStatus).toEqual(COMPLETED);
    expect(matchUp.winningSide).toEqual(1);
    const before = JSON.stringify(matchUp);
    const pointsBefore = matchUp.history?.points.length;

    const after = addPoint(matchUp, { winner: 1 });
    expect(after).toEqual(matchUp);
    expect(JSON.stringify(after)).toEqual(before);
    expect(after.history?.points.length).toEqual(pointsBefore);
    expect(after.score.sets).toHaveLength(1);
  });
});
