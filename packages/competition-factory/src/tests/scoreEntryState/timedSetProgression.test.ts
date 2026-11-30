import {
  columns,
  completedSets,
  createScoreEntryModel,
  enteredSets,
  isComplete,
  isSettled,
  setCell,
  winningSide,
} from '../../scoreEntryState';
import { enter, TB, typed } from './scoreEntryModelTestHelpers';
import { ScoringEngine } from '@Scoring/engine/ScoringEngine';
import { checkSetIsComplete } from '@Helpers/matchUpFormatCode/setRules/setCompletion';
import { validateSetScore, validateMatchUpScore } from '@Scoring/analysis/validateMatchUpScore';
import { analyzeSet } from '@Query/matchUp/analyzeSet';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { describe, expect, it } from 'vitest';

const format = 'SET3-S:T20/TB7-F:TB10';
const decider = { setIndex: 2, kind: 'games' };

describe('timed set progression at the desk', () => {
  it('closes a best-of at two wins, and reopens the deciding set when corrected to a split', () => {
    const won = typed(format, [4, 3], [4, 3]);
    expect(winningSide(won)).toBe(1);
    expect(columns(won)).not.toContainEqual(decider);
    const split = enter(won, 1, 3, 4);
    expect(columns(split)).toContainEqual(decider);
    expect(isComplete(split)).toBe(false);
  });

  it.each([1, 2] as const)('matches live play through a tiebreak at time won by side %i', (winner) => {
    const live = new ScoringEngine({ matchUpFormat: format });
    live.addSet({ side1Score: 4, side2Score: 3 });
    for (let i = 0; i < 3; i++) {
      live.addGame({ winner: 0 });
      live.addGame({ winner: 1 });
    }
    live.endSegment();
    let desk = typed(format, [4, 3], [3, 3]);
    expect(isSettled(desk, 1)).toBe(false);
    expect(columns(desk)).not.toContainEqual(decider);
    expect(columns(desk)).toContainEqual({ setIndex: 1, kind: 'tiebreak' });
    const loser = winner === 1 ? 2 : 1;
    desk = setCell(desk, TB(1, loser), 0);
    desk = setCell(desk, TB(1, winner), 3);
    expect(completedSets(desk)).toHaveLength(1);
    expect(enteredSets(desk)[1].winningSide).toBeUndefined();
    for (let i = 0; i < 7; i++) live.addPoint({ winner: winner === 1 ? 0 : 1 });
    desk = setCell(desk, TB(1, winner), 7);
    expect(isSettled(desk, 1)).toBe(true);
    const sets = enteredSets(desk);
    expect(live.getState().score!.sets![1]).toMatchObject(sets[1]);
    expect(isComplete(desk)).toBe(live.isComplete());
    expect(columns(desk).some((c) => c.setIndex === 2)).toBe(winner === 2);
    expect(enteredSets(createScoreEntryModel({ matchUpFormat: format, sets }))).toEqual(sets);
  });

  it('refuses an unsettled timed tiebreak before a later result while allowing it as an in-progress last set', () => {
    const first = { setNumber: 1, side1Score: 4, side2Score: 3, winningSide: 1 };
    const tied = { setNumber: 2, side1Score: 3, side2Score: 3 };
    const final = { setNumber: 3, side1TiebreakScore: 10, side2TiebreakScore: 8, winningSide: 1 };
    expect(validateMatchUpScore([first, tied], format, 'IN_PROGRESS').isValid).toBe(true);
    expect(validateMatchUpScore([first, tied, final], format, 'COMPLETED').isValid).toBe(false);
  });

  it('reopens an explicitly started tiebreak, then waits for the two-point margin', () => {
    const atTime = { setNumber: 1, side1Score: 0, side2Score: 0, side1TiebreakScore: 0, side2TiebreakScore: 0 };
    const matchUpFormat = 'SET1-S:T20/TB7';
    let desk = createScoreEntryModel({ matchUpFormat, sets: [atTime] });
    expect(enteredSets(desk)).toEqual([atTime]);
    desk = setCell(setCell(desk, TB(0, 2), 6), TB(0, 1), 7);
    expect(isSettled(desk, 0)).toBe(false);
    expect(checkSetIsComplete({ matchUpFormat, set: enteredSets(desk)[0] })).toBe(false);
    desk = setCell(desk, TB(0, 1), 8);
    expect(isComplete(desk)).toBe(true);
    expect(enteredSets(desk)[0]).toEqual({
      ...atTime,
      side1Score: 1,
      side1TiebreakScore: 8,
      side2TiebreakScore: 6,
      winningSide: 1,
    });
    desk = createScoreEntryModel({ matchUpFormat, sets: enteredSets(desk) });
    desk = setCell(setCell(desk, TB(0, 1), 6), TB(0, 2), 8);
    expect(enteredSets(desk)[0]).toEqual({
      ...atTime,
      side2Score: 1,
      side1TiebreakScore: 6,
      side2TiebreakScore: 8,
      winningSide: 2,
    });
  });

  it.each([
    [4, 3, 2, 7],
    [5, 3, 7, 2],
    [3, 3, 9, 0],
    [3, 3, 7, undefined],
  ])('refuses incompatible or incomplete tiebreak detail %j', (g1, g2, t1, t2) => {
    const set = { side1Score: g1, side2Score: g2, side1TiebreakScore: t1, side2TiebreakScore: t2 };
    expect(validateSetScore(set, format).isValid).toBe(false);
    expect(checkSetIsComplete({ matchUpFormat: format, set })).toBe(false);
    const analysis = analyzeSet({
      setObject: { ...set, setNumber: 1, winningSide: 1 },
      matchUpScoringFormat: parse(format),
    });
    expect(analysis.isValidSetOutcome).toBeFalsy();
    expect(analysis.winningSide).toBeUndefined();
  });

  it('allows every required period of an exactly format, including scoreless periods without a local tiebreak', () => {
    expect(columns(typed('SET3X-S:T10', [4, 3], [4, 3]))).toContainEqual(decider);
    expect(columns(typed('SET3XA-S:T10', [0, 0], [0, 0]))).toContainEqual(decider);
  });
});
