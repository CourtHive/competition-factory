import { segmentConforms } from '../../testHarness/scoringConformance/segments';
import { ScoringEngine } from '@Scoring/engine/ScoringEngine';
import { expect, it } from 'vitest';

const mixed = 'SET3-S:6/TB7-S2:T20/TB7-F:TB10';
const five = 'SET5-S:6/TB7-S2:T20/TB7-S3:4/TB7-S4:T15/TB7-S5:TB10';

it('uses the clock in the second set and the match tiebreak only after a split', () => {
  segmentConforms(mixed, 'g111111 g1 |', {
    sets: [
      [6, 0],
      [1, 0],
    ],
    complete: true,
    winningSide: 1,
  });
  segmentConforms(mixed, 'g111111 g12 | 2222222 1111111111', {
    sets: [
      [6, 0],
      [1, 2, [0, 7]],
      [1, 0, [10, 0]],
    ],
    complete: true,
    winningSide: 1,
  });
  const engine = new ScoringEngine({ matchUpFormat: mixed });
  engine.addSet({ side1Score: 6, side2Score: 4 });
  expect(engine.getSetInPlayFormat()).toMatchObject({ timed: true, minutes: 20 });
  engine.addGame({ winner: 0 });
  expect(engine.isComplete()).toBe(false);
  engine.endSegment();
  expect(engine.isComplete()).toBe(true);
});

it('uses the numbered rules in best of five, including early clinches', () => {
  segmentConforms(five, 'g111111 g1 | g1111', {
    sets: [
      [6, 0],
      [1, 0],
      [4, 0],
    ],
    complete: true,
    winningSide: 1,
  });
  segmentConforms(five, 'g111111 g2 | g1111 g1 |', {
    sets: [
      [6, 0],
      [0, 1],
      [4, 0],
      [1, 0],
    ],
    complete: true,
    winningSide: 1,
  });
  segmentConforms(five, 'g111111 g2 | g1111 g2 | 1111111111', {
    sets: [
      [6, 0],
      [0, 1],
      [4, 0],
      [0, 1],
      [1, 0, [10, 0]],
    ],
    complete: true,
    winningSide: 1,
  });
});

it('inherits the ordinary set between nonadjacent overrides', () => {
  segmentConforms('SET5-S:6/TB7-S2:TB5-S4:4/TB7-S5:TB10', 'g111111 22222 g222222 g1111 1111111111', {
    sets: [
      [6, 0],
      [0, 1, [0, 5]],
      [0, 6],
      [4, 0],
      [1, 0, [10, 0]],
    ],
    complete: true,
    winningSide: 1,
  });
});

it('substitutes timed and untimed second sets into a timed best-of-three', () => {
  segmentConforms('SET3-S:T15/TB7-S2:T20/TB7', 'g1 | g1 |', {
    sets: [
      [1, 0],
      [1, 0],
    ],
    complete: true,
    winningSide: 1,
  });
  segmentConforms('SET3-S:T15/TB7-S2:6/TB7', 'g1 | g111111', {
    sets: [
      [1, 0],
      [6, 0],
    ],
    complete: true,
    winningSide: 1,
  });
});
