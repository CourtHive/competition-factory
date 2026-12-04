import { getMatchUpCompetitiveProfile } from '@Query/matchUp/getMatchUpCompetitiveProfile';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { getScoreComponents } from '@Query/matchUp/scoreComponents';
import { describe, expect, it } from 'vitest';

// constants
import { COMPETITIVE, ROUTINE } from '@Constants/statsConstants';

const scoreOf = (scoreString: string, winningSide = 1) =>
  generateOutcomeFromScoreString({ scoreString, winningSide }).outcome.score;

const gamesOf = (scoreString: string, winningSide = 1) =>
  getScoreComponents({ score: scoreOf(scoreString, winningSide) }).games;

describe('the competitive spread counts each game once', () => {
  it('a tiebreak inside a games set is already in its 7-6', () => {
    expect(gamesOf('7-6(5) 6-1')).toEqual([13, 7]);
    expect(gamesOf('6-7(3) 6-4 6-3')).toEqual([18, 14]);
  });

  it('no extra game goes to the match loser across several tiebreak sets', () => {
    expect(gamesOf('7-6(5) 6-7(0) 7-6(5)')).toEqual([20, 19]);
  });

  // a score string reads from the winner's side, so winningSide 2 mirrors it
  it('a set decided by a tiebreak alone counts one game to the side that won it', () => {
    expect(gamesOf('6-3 3-6 [10-8]')).toEqual([10, 9]);
    expect(gamesOf('6-3 3-6 [10-8]', 2)).toEqual([9, 10]);
  });

  it('bands 7-6(5) 6-1 by 13-7, not 14-7', () => {
    const matchUp: any = { matchUpId: 'm', winningSide: 1, score: scoreOf('7-6(5) 6-1') };
    const profile = getMatchUpCompetitiveProfile({ matchUp });
    expect(profile).toMatchObject({ competitiveness: COMPETITIVE, pctSpread: 54 });
    expect(profile.competitiveness).not.toEqual(ROUTINE);
  });
});
