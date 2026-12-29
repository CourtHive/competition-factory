import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';
import { BYE, COMPLETED, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A BYE DUAL'S LINES CARRY NO RESULT. A TEAM dual that becomes a BYE (here: the team in its seat was fed there as the
 * loser of a Main dual, and that dual is changed to a DOUBLE_WALKOVER, so the seat is a BYE) reads as the BYE, and so
 * does each of its lines. A line of that dual that already held a result kept its winningSide (and its status), so a
 * BYE line carried a winner, and a winner given to a BYE. Its lines now lose winningSide, score and result status with
 * the BYE, and nothing else changes.
 */

type Route = 'direct' | 'executionQueue';

const all = () => tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
const dual = (structureName: string, roundNumber: number, roundPosition: number): any =>
  all().find(
    (m: any) =>
      !m.collectionId &&
      m.structureName === structureName &&
      m.roundNumber === roundNumber &&
      m.roundPosition === roundPosition,
  );
const seat = (side: any) => {
  if (side.bye) return 'BYE';
  return side.participantId ? 'P' : '-';
};
const storedDraw = () => tournamentEngine.getEvent({ drawId: 'd' }).drawDefinition;
const storedMatchUps = (): any[] =>
  storedDraw().structures.flatMap((structure: any) =>
    (structure.matchUps ?? []).flatMap((m: any) => [m, ...(m.tieMatchUps ?? [])]),
  );
const storedMatchUp = (matchUpId: string) => storedMatchUps().find((m) => m.matchUpId === matchUpId);

function call(route: Route, params: any) {
  if (route === 'direct') return tournamentEngine.setMatchUpStatus(params);
  return tournamentEngine.executionQueue([{ method: 'setMatchUpStatus', params }]);
}

function teamDraw() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        tieFormat: resolveTieFormat('DOMINANT_DUO'),
        drawType: FEED_IN_CHAMPIONSHIP,
        eventType: TEAM,
        drawSize: 8,
        drawId: 'd',
      },
    ],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
}

/**
 * Main R1P1's loser is fed to Consolation R1P1's side 1; that dual is given a WALKOVER to its empty side 2 (an exit
 * awaiting the team still to come), and one of its lines is DEFAULTED to the team present. A line of Main R1P2 is
 * scored too, as a line that must not change.
 */
function lineResultUnderAFedSeat() {
  teamDraw();
  let result: any = playFixtureResult({
    matchUpId: dual('Main', 1, 1).matchUpId,
    outcome: { winningSide: 2 },
    drawId: 'd',
  });
  expect(result.success).toEqual(true);
  const consolation = dual('Consolation', 1, 1);
  expect(consolation.sides.map((side: any) => !!side.participantId)).toEqual([true, false]);
  result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
    matchUpId: consolation.matchUpId,
    drawId: 'd',
  });
  expect(result.success).toEqual(true);
  const line = consolation.tieMatchUps[0];
  result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
    matchUpId: line.matchUpId,
    drawId: 'd',
  });
  expect(result.success).toEqual(true);

  const otherLine = dual('Main', 1, 2).tieMatchUps[0];
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '8-3', winningSide: 1 });
  result = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: otherLine.matchUpId, outcome });
  expect(result.success).toEqual(true);

  // CONTROL: the line holds its result under a dual that is not a BYE
  const held = storedMatchUp(line.matchUpId);
  expect([held.matchUpStatus, held.winningSide]).toEqual([DEFAULTED, 1]);
  expect(held.schedule?.scoredTime).toBeDefined();
  return { consolationId: consolation.matchUpId, lineId: line.matchUpId, otherLineId: otherLine.matchUpId };
}

const toByeDual = (route: Route) =>
  call(route, {
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: dual('Main', 1, 1).matchUpId,
    allowChangePropagation: true,
    drawId: 'd',
  });

/** a stored line as it holds no result: what a line's own clear leaves, its result's every field gone */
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

describe('a line of a dual that becomes a BYE', () => {
  it.each<Route>(['direct', 'executionQueue'])('loses its result with the BYE (%s)', (route) => {
    const { consolationId, lineId, otherLineId } = lineResultUnderAFedSeat();
    const otherBefore = JSON.stringify(storedMatchUp(otherLineId));

    const modified: string[] = [];
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (notices: any[]) => notices.forEach((n) => modified.push(n.matchUp.matchUpId)),
      },
    });
    const result: any = toByeDual(route);
    expect(result.success).toEqual(true);

    const consolation = dual('Consolation', 1, 1);
    expect(consolation.matchUpId).toEqual(consolationId);
    expect(consolation.matchUpStatus).toEqual(BYE);
    expect(consolation.sides.some((side: any) => side.bye)).toEqual(true);
    // every line reads as the BYE, and none carries a winner or a score
    for (const line of consolation.tieMatchUps) {
      expect(line.matchUpStatus).toEqual(BYE);
      expect(line.winningSide).toBeUndefined();
      expect(checkScoreHasValue({ score: line.score })).toEqual(false);
    }
    for (const line of storedMatchUp(consolationId).tieMatchUps) expectNoResult(line);
    // the line that lost its result is announced
    expect(modified).toContain(lineId);
    // a line of another dual keeps its result, untouched
    expect(JSON.stringify(storedMatchUp(otherLineId))).toEqual(otherBefore);
    expect(storedMatchUp(otherLineId).matchUpStatus).toEqual(COMPLETED);
  });

  it('changes nothing else: the draw is as it would be had the line held no result', () => {
    // the same calls, with and without the line's result: the draws differ in nothing but ids and stamps
    const shape = (withLineResult: boolean) => {
      teamDraw();
      playFixtureResult({
        drawId: 'd',
        matchUpId: dual('Main', 1, 1).matchUpId,
        outcome: { winningSide: 2 },
      });
      const consolation = dual('Consolation', 1, 1);
      tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: WALKOVER, winningSide: 2 },
        matchUpId: consolation.matchUpId,
        drawId: 'd',
      });
      if (withLineResult)
        tournamentEngine.setMatchUpStatus({
          outcome: { matchUpStatus: DEFAULTED, winningSide: 1 },
          matchUpId: consolation.tieMatchUps[0].matchUpId,
          drawId: 'd',
        });
      expect(toByeDual('direct').success).toEqual(true);
      return all().map((m: any) =>
        [
          m.structureName,
          m.roundNumber,
          m.roundPosition ?? m.collectionPosition,
          m.collectionId ? 'line' : 'dual',
          m.matchUpStatus,
          m.winningSide,
          m.score?.scoreStringSide1 ?? '',
          (m.sides ?? []).map(seat).join('/'),
        ].join('|'),
      );
    };
    expect(shape(true).sort()).toEqual(shape(false).sort());
  });
});
