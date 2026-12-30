import { enterManualWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { decideTeamByLines } from '@Tests/testHarness/teamByLines';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';

/**
 * A CLEAR OF A DUAL CLEARS ITS LINES. A `TO_BE_PLAYED` clear (no winner, no score) of a TEAM dual whose lines held
 * results was accepted, and the lines kept them. The dual then read as never played, so its source duals could be reset
 * too: both teams left it, and the decided lines stayed decided with nobody on them (a `WALKOVER` with a winner and
 * empty sides). The dual's clear now removes every line's result (score, winner, result status, exit data) with its
 * own, in the same write, on every route, and announces each line it changes; un-deciding the dual takes its winner
 * back out of the next dual as before. A dual whose lines hold no result clears as it did.
 */

type Route = 'direct' | 'executionQueue';
const CLEAR = { matchUpStatus: TO_BE_PLAYED };

const duals = (): any[] =>
  tournamentEngine.allDrawMatchUps({ drawId: 'd', inContext: true }).matchUps.filter((m: any) => !m.collectionId);
const dual = (roundNumber: number, roundPosition: number): any =>
  duals().find((m: any) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);
const storedLines = (matchUpId: string): any[] =>
  tournamentEngine
    .getEvent({ drawId: 'd' })
    .drawDefinition.structures.flatMap((structure: any) => structure.matchUps ?? [])
    .find((m: any) => m.matchUpId === matchUpId).tieMatchUps;
const decided = (line: any) => !!line.winningSide || ![TO_BE_PLAYED, undefined].includes(line.matchUpStatus);

function call(route: Route, params: any) {
  if (route === 'direct') return tournamentEngine.setMatchUpStatus(params);
  return tournamentEngine.executionQueue([{ method: 'setMatchUpStatus', params }]);
}

function teamDraw() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId: 'd', drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
}

const set = (matchUpId: string, outcome: any, extra: any = {}) =>
  tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome, ...extra });

/** both round 1 duals won by side 2, then two lines of the final given a WALKOVER to side 1: the final is decided */
function decidedFinal() {
  teamDraw();
  decideTeamByLines({ drawId: 'd', matchUpId: dual(1, 1).matchUpId, winningSide: 2 });
  decideTeamByLines({ drawId: 'd', matchUpId: dual(1, 2).matchUpId, winningSide: 2 });
  const final = dual(2, 1);
  const lineIds = final.tieMatchUps.slice(0, 2).map((line: any) => line.matchUpId);
  for (const lineId of lineIds) expect(set(lineId, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toEqual(true);
  const after = dual(2, 1);
  // CONTROL: the final is decided by its lines
  expect([after.matchUpStatus, after.winningSide]).toEqual([COMPLETED, 1]);
  expect(storedLines(final.matchUpId).filter(decided).length).toEqual(2);
  return { finalId: final.matchUpId, lineIds };
}

/** a stored line with no result: what a line's own clear leaves */
function expectNoResult(line: any) {
  expect(line.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(line.winningSide).toBeUndefined();
  expect(checkScoreHasValue({ score: line.score })).toEqual(false);
  expect(line.matchUpStatusCode).toBeUndefined();
  expect(line.sideStatusCodes).toBeUndefined();
  expect(line.sideExitProvenance).toBeUndefined();
  expect(line.orderOfFinish).toBeUndefined();
  expect(line.schedule?.scoredTime).toBeUndefined();
}

describe('a dual-level clear', () => {
  it.each<Route>(['direct', 'executionQueue'])('clears the lines of a decided dual with it (%s)', (route) => {
    const { finalId, lineIds } = decidedFinal();
    const modified: string[] = [];
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (notices: any[]) => notices.forEach((n) => modified.push(n.matchUp.matchUpId)),
      },
    });

    const result: any = call(route, { drawId: 'd', matchUpId: finalId, outcome: CLEAR });
    expect(result.success).toEqual(true);

    const final = dual(2, 1);
    expect([final.matchUpStatus, final.winningSide]).toEqual([TO_BE_PLAYED, undefined]);
    expect(checkScoreHasValue({ score: final.score })).toEqual(false);
    for (const line of storedLines(finalId)) expectNoResult(line);
    // each line it changed is announced; both teams stay in the final
    for (const lineId of lineIds) expect(modified).toContain(lineId);
    expect(final.sides.every((side: any) => side.participantId)).toEqual(true);
  });

  it.each<[string, boolean]>([
    ['after a dual WALKOVER override', true],
    ['with no override', false],
  ])('then resetting both source duals leaves no decided line without participants (%s)', (_label, override) => {
    const { finalId } = decidedFinal();
    if (override) {
      expect(set(finalId, { matchUpStatus: WALKOVER, winningSide: 2 }).success).toEqual(true);
      expect(set(finalId, CLEAR).success).toEqual(true);
      expect(dual(2, 1).matchUpStatus).toBe(COMPLETED);
    }
    expect(set(finalId, CLEAR).success).toEqual(true);
    expect(set(dual(1, 2).matchUpId, CLEAR).success).toEqual(true);
    expect(set(dual(1, 1).matchUpId, CLEAR).success).toEqual(true);

    const final = dual(2, 1);
    expect(final.sides.some((side: any) => side.participantId)).toEqual(false);
    const strandedLines = duals()
      .flatMap((m: any) => m.tieMatchUps)
      .filter((line: any) => decided(line) && !line.sides?.every((side: any) => side.participantId));
    expect(strandedLines).toEqual([]);
    for (const line of storedLines(finalId)) expectNoResult(line);
  });

  it('takes the cleared dual winner back out of the next dual, as before', () => {
    teamDraw();
    const first = dual(1, 1);
    const lineIds = first.tieMatchUps.map((line: any) => line.matchUpId);
    for (const lineId of lineIds) expect(set(lineId, { winningSide: 1 }).success).toEqual(true);
    expect([dual(1, 1).matchUpStatus, dual(1, 1).winningSide]).toEqual([COMPLETED, 1]);
    expect(dual(2, 1).sides.filter((side: any) => side.participantId).length).toEqual(1);

    expect(set(first.matchUpId, CLEAR).success).toEqual(true);
    expect([dual(1, 1).matchUpStatus, dual(1, 1).winningSide]).toEqual([TO_BE_PLAYED, undefined]);
    for (const line of storedLines(first.matchUpId)) expectNoResult(line);
    expect(dual(2, 1).sides.filter((side: any) => side.participantId).length).toEqual(0);
  });

  it('clears an in-progress dual and its one decided line', () => {
    teamDraw();
    const first = dual(1, 1);
    expect(set(first.tieMatchUps[0].matchUpId, { winningSide: 2 }).success).toEqual(true);
    expect(dual(1, 1).matchUpStatus).toEqual(IN_PROGRESS);
    expect(set(first.matchUpId, CLEAR).success).toEqual(true);
    expect(dual(1, 1).matchUpStatus).toEqual(TO_BE_PLAYED);
    for (const line of storedLines(first.matchUpId)) expectNoResult(line);
  });

  it('clears a dual whose lines hold no result as before: its lines are not written', () => {
    teamDraw();
    const first = dual(1, 1);
    // a dual decided by its own call, its lines unplayed
    expect(enterManualWinner({ drawId: 'd', matchUpId: first.matchUpId, outcome: { winningSide: 1 } }).success).toEqual(
      true,
    );
    const linesBefore = JSON.stringify(storedLines(first.matchUpId));
    const modified: string[] = [];
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (notices: any[]) => notices.forEach((n) => modified.push(n.matchUp.matchUpId)),
      },
    });
    expect(set(first.matchUpId, CLEAR).success).toEqual(true);
    expect([dual(1, 1).matchUpStatus, dual(1, 1).winningSide]).toEqual([TO_BE_PLAYED, undefined]);
    expect(JSON.stringify(storedLines(first.matchUpId))).toEqual(linesBefore);
    expect(first.tieMatchUps.some((line: any) => modified.includes(line.matchUpId))).toEqual(false);
  });

  it('a clear of one line clears that line alone', () => {
    const { finalId, lineIds } = decidedFinal();
    expect(set(lineIds[0], { ...CLEAR, score: { scoreStringSide1: '', scoreStringSide2: '' } }).success).toEqual(true);
    const lines = storedLines(finalId);
    expectNoResult(lines.find((line: any) => line.matchUpId === lineIds[0]));
    expect(lines.find((line: any) => line.matchUpId === lineIds[1]).winningSide).toEqual(1);
  });

  it('clears the lines of a hand-scored dual (disableAutoCalc) too, and the dual stays hand-scored', () => {
    teamDraw();
    const first = dual(1, 1);
    expect(set(first.matchUpId, { winningSide: 2 }, { disableAutoCalc: true }).success).toEqual(true);
    const lineId = first.tieMatchUps[0].matchUpId;
    expect(set(lineId, { winningSide: 1 }).success).toEqual(true);
    // CONTROL: the line is decided, and the dual keeps the winner it was given by hand
    expect([dual(1, 1).winningSide, storedLines(first.matchUpId)[0].winningSide]).toEqual([2, 1]);

    expect(set(first.matchUpId, CLEAR).success).toEqual(true);
    const cleared = dual(1, 1);
    expect([cleared.matchUpStatus, cleared.winningSide]).toEqual([TO_BE_PLAYED, undefined]);
    for (const line of storedLines(first.matchUpId)) expectNoResult(line);
    // clearing is not resuming: the dual is still scored by hand (`enableTieAutoCalc` resumes it)
    expect(cleared._disableAutoCalc ?? cleared.disableAutoCalc).toEqual(true);
  });
});
