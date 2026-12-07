import { buildCounters } from '@Scoring/statistics/counters';
import { expect, it } from 'vitest';

it('counts every recorded shot of a rally by hand, for the player who hit it', () => {
  const point: any = {
    winner: 0,
    server: 0,
    hand: 'Forehand',
    result: 'Winner',
    shots: [
      { shotNumber: 1, player: 0, stroke: 'Forehand' },
      { shotNumber: 2, player: 1, stroke: 'Backhand Slice' },
      { shotNumber: 3, player: 0, stroke: 'Forehand Volley' },
      { shotNumber: 4, player: 1, stroke: 'Overhead Smash' },
    ],
  };
  const counters: any = buildCounters([point]);
  expect(counters.teams[0].forehandShots.length).toEqual(2);
  expect(counters.teams[1].backhandShots.length).toEqual(1);
  expect(counters.teams[1].forehandShots).toBeUndefined();
  // the existing hand category still counts the point once, by its final shot
  expect(counters.teams[0].Forehand.length).toEqual(1);
});
