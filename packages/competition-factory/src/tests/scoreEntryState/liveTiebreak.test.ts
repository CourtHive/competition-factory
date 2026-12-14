/**
 * A tiebreak IN PLAY: the games level where the set's tiebreak is played (6-6 in a set to six, 5-5 at `@5`) and the
 * points so far. A match stopped at 6-6, 3-2 in the tiebreak, must be recordable as IN_PROGRESS, INCOMPLETE or
 * SUSPENDED: the tiebreak cells stay open at 6-6, the typed pair is judged as points still in play, and the set the
 * engine receives is one it accepts.
 *
 * The live points are written the way the scoring kernel writes them while a tiebreak is in play: the games stay
 * level and the points are the game in play's, `side1PointScore` / `side2PointScore` on the set. Tiebreak fields are
 * written only when the tiebreak is won, which makes the set 7-6.
 */
import { generateScoreString } from '../../scoring/views/generateScoreString';
import { G, TB, typed } from './scoreEntryModelTestHelpers';
import { mocksEngine, tournamentEngine } from '../..';
import { describe, expect, it } from 'vitest';
import {
  chooseMatchEnding,
  clearGate,
  columns,
  createScoreEntryModel,
  enteredFactorySets,
  footerState,
  matchUpConfigFor,
  scoreEntryIssue,
  setCell,
  submission,
  toEngineOutcome,
  typeDigit,
  unrecordedTiebreakSets,
} from '../../scoreEntryState';

import type { ScoreEntryModel } from '../../scoreEntryState';

const FORMAT = 'SET3-S:6/TB7';
const OPEN_GATE = clearGate({ clearable: true, openedOnRecordedOutcome: false, holdsEntry: true, cleared: false });

const hasTiebreakColumn = (model: ScoreEntryModel, setIndex: number) =>
  columns(model).some((slot) => slot.kind === 'tiebreak' && slot.setIndex === setIndex);

/** 6-4, then 6-6 with the given live points typed into the tiebreak cells. */
function liveAt(points: [number?, number?], matchUpFormat = FORMAT, level = 6): ScoreEntryModel {
  let model = typed(matchUpFormat, [6, 4], [level, level]);
  if (points[0] !== undefined) model = setCell(model, TB(1, 1), points[0]);
  if (points[1] !== undefined) model = setCell(model, TB(1, 2), points[1]);
  return model;
}

const withEnding = (model: ScoreEntryModel, status: string): ScoreEntryModel => ({
  ...model,
  ending: chooseMatchEnding(model.ending, status),
});

describe('a tiebreak in play', () => {
  it('opens the tiebreak cells at 6-6, and keeps them once points are in', () => {
    expect(hasTiebreakColumn(typed(FORMAT, [6, 4], [6, 6]), 1)).toBe(true);
    expect(hasTiebreakColumn(liveAt([3, 2]), 1)).toBe(true);
  });

  it('opens them at the tiebreak level of a TB@ set, and not past it', () => {
    expect(hasTiebreakColumn(typed('SET3-S:6/TB7@5', [6, 4], [5, 5]), 1)).toBe(true);
    expect(hasTiebreakColumn(typed('SET3-S:4/TB7@3', [4, 1], [3, 3]), 1)).toBe(true);
    // 4-4 is not where a set to six plays its tiebreak
    expect(hasTiebreakColumn(typed(FORMAT, [6, 4], [4, 4]), 1)).toBe(false);
  });

  it('keeps the tiebreak cells when a smart 7 is changed back to 6', () => {
    // Smart: a 6 typed into an empty cell writes 7 opposite, and the 7-6 calls for the tiebreak
    let model = typed(FORMAT, [6, 4]);
    model = typeDigit(model, { cell: G(1, 1), digit: 6, complement: true });
    expect([model.sets[1].side1, model.sets[1].side2]).toEqual([6, 7]);
    expect(hasTiebreakColumn(model, 1)).toBe(true);

    model = setCell(model, G(1, 2), 6);
    expect(hasTiebreakColumn(model, 1)).toBe(true);
  });

  it('records both sides as typed: no complement is derived with no games loser', () => {
    let model = typed(FORMAT, [6, 4], [6, 6]);
    model = typeDigit(model, { cell: TB(1, 1), digit: 3, complement: true });
    model = typeDigit(model, { cell: TB(1, 2), digit: 2, complement: true });
    expect(model.sets[1]).toMatchObject({ side1: 6, side2: 6, tiebreak1: 3, tiebreak2: 2 });
  });

  it('writes the live points as the set in play points, never as tiebreak scores', () => {
    const [, set] = enteredFactorySets(liveAt([3, 2]).sets, matchUpConfigFor(FORMAT));
    expect(set).toEqual({ setNumber: 2, side1Score: 6, side2Score: 6, side1PointScore: 3, side2PointScore: 2 });
  });

  it('is a valid unfinished score, submittable with each ending that keeps one', () => {
    const live = liveAt([3, 2]);
    expect(scoreEntryIssue(live)).toBeUndefined();
    // a tiebreak in play is not one whose points went unrecorded
    expect(unrecordedTiebreakSets(live)).toEqual([]);

    for (const status of ['IN_PROGRESS', 'INCOMPLETE', 'SUSPENDED']) {
      const view = { model: withEnding(live, status) };
      expect(footerState(view, OPEN_GATE).submitDisabled).toBe(false);
      expect(submission(view, OPEN_GATE)).toMatchObject({ matchUpStatus: status, winningSide: undefined });
    }
  });

  it('is accepted by the engine for each ending, and reopens with its points', () => {
    const live = liveAt([3, 2]);
    const sets = enteredFactorySets(live.sets, matchUpConfigFor(FORMAT));

    for (const matchUpStatus of ['IN_PROGRESS', 'INCOMPLETE', 'SUSPENDED']) {
      mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, matchUpFormat: FORMAT }], setState: true });
      const target: any = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } })
        .matchUps?.[0];
      const outcome = toEngineOutcome({ matchUpStatus, sets } as any, FORMAT);

      let result: any = tournamentEngine.setMatchUpStatus({
        matchUpId: target.matchUpId,
        drawId: target.drawId,
        outcome,
      });
      expect(result.success).toBe(true);

      result = tournamentEngine.findMatchUp({ matchUpId: target.matchUpId, drawId: target.drawId, inContext: true });
      expect(result.matchUp.matchUpStatus).toBe(matchUpStatus);
      // the score string shows the points so far beside the level games, from each side's view
      expect(result.matchUp.score.scoreStringSide1).toBe('6-4 6-6 (3-2)');
      expect(result.matchUp.score.scoreStringSide2).toBe('4-6 6-6 (2-3)');

      const reopened = createScoreEntryModel({ matchUpFormat: FORMAT, sets: result.matchUp.score.sets });
      expect(reopened.sets[1]).toMatchObject({ side1: 6, side2: 6, tiebreak1: 3, tiebreak2: 2 });
      expect(hasTiebreakColumn(reopened, 1)).toBe(true);
    }
  });

  it('accepts 6-6 with no points yet', () => {
    const level = typed(FORMAT, [6, 4], [6, 6]);
    expect(scoreEntryIssue(level)).toBeUndefined();
    expect(footerState({ model: withEnding(level, 'SUSPENDED') }, OPEN_GATE).submitDisabled).toBe(false);
  });

  it('refuses points that end the tiebreak or could not be reached', () => {
    // 7-3 ends a tiebreak to seven, and 9-5 is never on the scoreboard: either way the set is no longer 6-6
    for (const points of [
      [7, 3],
      [3, 7],
      [9, 5],
    ] as [number, number][]) {
      const issue = scoreEntryIssue(withEnding(liveAt(points), 'IN_PROGRESS'));
      expect(issue).toMatchObject({ code: 'INVALID_SET', setIndex: 1 });
    }
  });

  it('accepts points still level or a point apart past the target', () => {
    for (const points of [
      [6, 6],
      [7, 6],
      [10, 11],
    ] as [number, number][]) {
      expect(scoreEntryIssue(withEnding(liveAt(points), 'IN_PROGRESS'))).toBeUndefined();
    }
  });

  it('ends a no-advantage tiebreak at the target', () => {
    const noAd = 'SET3-S:6/TB7NOAD';
    expect(scoreEntryIssue(withEnding(liveAt([6, 6], noAd), 'IN_PROGRESS'))).toBeUndefined();
    expect(scoreEntryIssue(withEnding(liveAt([7, 6], noAd), 'IN_PROGRESS'))).toMatchObject({ code: 'INVALID_SET' });
  });

  it('holds at the tiebreak level of a TB@ set', () => {
    const at5 = 'SET3-S:6/TB7@5';
    const [, set] = enteredFactorySets(liveAt([4, 4], at5, 5).sets, matchUpConfigFor(at5));
    expect(set).toEqual({ setNumber: 2, side1Score: 5, side2Score: 5, side1PointScore: 4, side2PointScore: 4 });
    expect(scoreEntryIssue(withEnding(liveAt([4, 4], at5, 5), 'IN_PROGRESS'))).toBeUndefined();
  });

  it('leaves a finished 7-6 tiebreak as it was', () => {
    let model = typed(FORMAT, [6, 4], [7, 6]);
    model = typeDigit(model, { cell: TB(1, 2), digit: 3, complement: true });
    const [, set] = enteredFactorySets(model.sets, matchUpConfigFor(FORMAT));
    expect(set).toMatchObject({
      side1Score: 7,
      side2Score: 6,
      side1TiebreakScore: 7,
      side2TiebreakScore: 3,
      winningSide: 1,
    });
    expect(set).not.toHaveProperty('side1PointScore');
  });
});

describe('the score string of a tiebreak in play', () => {
  const set2 = (over: Record<string, unknown>) => ({ setNumber: 2, ...over });
  const first = { setNumber: 1, side1Score: 6, side2Score: 4, winningSide: 1 };
  const text = (set: Record<string, unknown>, matchUpFormat: string | undefined = FORMAT, reversed = false) =>
    generateScoreString({ sets: [first, set], matchUpFormat, reversed });

  it('prints the points so far beside the level games', () => {
    const live = set2({ side1Score: 6, side2Score: 6, side1PointScore: 3, side2PointScore: 2 });
    expect(text(live)).toBe('6-4 6-6 (3-2)');
    expect(text(live, FORMAT, true)).toBe('4-6 6-6 (2-3)');
    expect(
      text(set2({ side1Score: 5, side2Score: 5, side1PointScore: '4', side2PointScore: '4' }), 'SET3-S:6/TB7@5'),
    ).toBe('6-4 5-5 (4-4)');
  });

  it('prints no points for a game in play, an unknown format or a finished tiebreak', () => {
    expect(text(set2({ side1Score: 4, side2Score: 4, side1PointScore: 3, side2PointScore: 2 }))).toBe('6-4 4-4');
    expect(text(set2({ side1Score: 6, side2Score: 6, side1PointScore: 3, side2PointScore: 2 }), '')).toBe('6-4 6-6');
    expect(text(set2({ side1Score: 6, side2Score: 6 }))).toBe('6-4 6-6');
    expect(
      text(set2({ side1Score: 7, side2Score: 6, side1TiebreakScore: 7, side2TiebreakScore: 3, winningSide: 1 })),
    ).toBe('6-4 7-6(3)');
  });
});
