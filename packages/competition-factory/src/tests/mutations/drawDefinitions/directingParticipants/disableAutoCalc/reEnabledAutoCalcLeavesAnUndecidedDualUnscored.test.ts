import { expectTeamWinnerRefused } from '@Tests/testHarness/outcome/manualTeamWinner';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A DUAL WHOSE LINES HOLD NO RESULT HOLDS NO SCORE ONCE ITS AUTO-CALC IS ENABLED AGAIN. A TEAM dual given a winner with
 * auto-calc disabled, then switched back to its lines without a named winner, has no projected winner, so it
 * returns to TO_BE_PLAYED. It also took their tally as its score, 0-0, and stood to be played carrying a score, where a
 * dual never touched holds none. The dual now holds no score, as a line's tally leaves it when the dual's lines hold no
 * result. Reached with no line ever decided, and with a line decided and then cleared by a reset of the dual. A dual
 * with a decided line keeps its tally.
 */

const DRAW_ID = 'd';

const duals = (): any[] =>
  tournamentEngine
    .allDrawMatchUps({ drawId: DRAW_ID, inContext: true })
    .matchUps.filter((matchUp: any) => !matchUp.collectionId);
const dual = (roundNumber: number, roundPosition: number): any =>
  duals().find((matchUp: any) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition);
const stored = (matchUpId: string): any =>
  tournamentEngine
    .getEvent({ drawId: DRAW_ID })
    .drawDefinition.structures.flatMap((structure: any) => structure.matchUps ?? [])
    .find((matchUp: any) => matchUp.matchUpId === matchUpId);
const set = (matchUpId: string, outcome: any, extra: any = {}) =>
  tournamentEngine.setMatchUpStatus({ drawId: DRAW_ID, matchUpId, outcome, ...extra });

function teamDraw() {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: DRAW_ID, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    nonRandom: 1,
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: DRAW_ID });
  return dual(1, 1).matchUpId;
}

function undecidedWithScore() {
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId: DRAW_ID, inContext: true });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: DRAW_ID });
  return getInvariantViolations({ matchUps, drawDefinition }).filter(({ rule }) => rule === 'UNDECIDED_WITH_SCORE');
}

/** the dual as one never touched holds it: to be played, no winner, and no score at all */
function expectUntouched(matchUpId: string) {
  const matchUp = stored(matchUpId);
  expect(matchUp.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(matchUp.winningSide).toBeUndefined();
  expect('score' in matchUp).toEqual(false);
  expect(dual(1, 1).score).toBeUndefined();
  expect(undecidedWithScore()).toEqual([]);
}

describe('re-enabling auto-calc on a dual whose lines hold no result', () => {
  it('an untouched dual holds no score', () => {
    const matchUpId = teamDraw();
    expectUntouched(matchUpId);
  });

  it('no line ever decided: the dual is left as an untouched one', () => {
    const matchUpId = teamDraw();
    let result: any = set(matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    expect(result.success).toEqual(true);
    expect(stored(matchUpId).matchUpStatus).toEqual(COMPLETED);

    expectTeamWinnerRefused({ drawId: DRAW_ID, matchUpId, outcome: { winningSide: 1 }, enableAutoCalc: true });
    result = set(matchUpId, {}, { enableAutoCalc: true });
    expect(result.success).toEqual(true);
    expectUntouched(matchUpId);
  });

  it('no line ever decided, through enableTieAutoCalc', () => {
    const matchUpId = teamDraw();
    let result: any = set(matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    expect(result.success).toEqual(true);

    result = tournamentEngine.enableTieAutoCalc({ drawId: DRAW_ID, matchUpId });
    expect(result.success).toEqual(true);
    expectUntouched(matchUpId);
  });

  it('a decided line cleared by a reset of the dual: the dual is left as an untouched one', () => {
    const matchUpId = teamDraw();
    const lineId = dual(1, 1).tieMatchUps[0].matchUpId;
    let result: any = set(lineId, { matchUpStatus: WALKOVER, winningSide: 2 });
    expect(result.success).toEqual(true);
    expect(stored(matchUpId).matchUpStatus).toEqual(IN_PROGRESS);

    // the reset clears the dual's lines with its own result
    result = set(matchUpId, { matchUpStatus: TO_BE_PLAYED });
    expect(result.success).toEqual(true);
    expect(dual(1, 1).tieMatchUps.every((line: any) => !line.winningSide)).toEqual(true);

    result = set(matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    expect(result.success).toEqual(true);

    expectTeamWinnerRefused({ drawId: DRAW_ID, matchUpId, outcome: { winningSide: 1 }, enableAutoCalc: true });
    result = set(matchUpId, {}, { enableAutoCalc: true });
    expect(result.success).toEqual(true);
    expectUntouched(matchUpId);
  });

  it('a score entered by hand on the dual is removed with its winner', () => {
    const matchUpId = teamDraw();
    const score = {
      sets: [{ setNumber: 1, side1Score: 3, side2Score: 1, winningSide: 1 }],
      scoreStringSide1: '3-1',
      scoreStringSide2: '1-3',
    };
    let result: any = set(matchUpId, { matchUpStatus: COMPLETED, winningSide: 1, score }, { disableAutoCalc: true });
    expect(result.success).toEqual(true);
    expect(stored(matchUpId).score.scoreStringSide1).toEqual('3-1');

    result = set(matchUpId, {}, { enableAutoCalc: true });
    expect(result.success).toEqual(true);
    expectUntouched(matchUpId);
  });

  it('a dual with a decided line keeps its tally', () => {
    const matchUpId = teamDraw();
    const lineId = dual(1, 1).tieMatchUps[0].matchUpId;
    let result: any = set(lineId, { matchUpStatus: WALKOVER, winningSide: 2 });
    expect(result.success).toEqual(true);

    result = set(matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    expect(result.success).toEqual(true);
    expect(stored(matchUpId).winningSide).toEqual(1);

    expectTeamWinnerRefused({ drawId: DRAW_ID, matchUpId, outcome: { winningSide: 1 }, enableAutoCalc: true });
    result = set(matchUpId, {}, { enableAutoCalc: true });
    expect(result.success).toEqual(true);
    const matchUp = stored(matchUpId);
    expect(matchUp.matchUpStatus).toEqual(IN_PROGRESS);
    expect(matchUp.winningSide).toBeUndefined();
    expect(matchUp.score.scoreStringSide1).toEqual('0-1');
    expect(matchUp.score.scoreStringSide2).toEqual('1-0');
    expect(checkScoreHasValue({ score: matchUp.score })).toEqual(true);
    expect(undecidedWithScore()).toEqual([]);
  });

  it('a refused enable writes nothing: the winner has played on', () => {
    const matchUpId = teamDraw();
    let result: any = set(matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
    expect(result.success).toEqual(true);
    result = playFixtureResult({ drawId: DRAW_ID, matchUpId: dual(1, 2).matchUpId, outcome: { winningSide: 1 } });
    expect(result.success).toEqual(true);
    // a line of the final decided: the dual's winner has played on
    result = set(dual(2, 1).tieMatchUps[0].matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
    expect(result.success).toEqual(true);

    const before = structuredClone(stored(matchUpId));
    result = set(matchUpId, { winningSide: 1 }, { enableAutoCalc: true });
    expect(result.error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    expect(stored(matchUpId)).toEqual(before);
  });
});
