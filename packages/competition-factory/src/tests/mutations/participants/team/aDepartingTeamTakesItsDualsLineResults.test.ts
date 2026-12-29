import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FEED_IN_CHAMPIONSHIP } from '@Constants/drawDefinitionConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { TEAM } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A TEAM THAT DEPARTS FROM A DUAL TAKES THE DUAL'S LINE RESULTS WITH IT.
 *
 * A Main dual's DEFAULTED, carried to the Consolation, leaves the defaulted team waiting there with an exit and no
 * opponent yet; a line of that waiting dual is given a result. Resetting the Main dual takes the team back out of the
 * Consolation, and the dual's side is empty again. The line kept its result with nobody on it (a WALKOVER with a winner
 * and two empty sides). Now every line of a dual a team departs from, leaving a side with no team, is cleared as a
 * dual's own clear clears it, and announced, on every route. A seat that is filled, not emptied, keeps its lines.
 */

type Route = 'direct' | 'executionQueue';
const drawId = 'departingLines';

const all = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const dualAt = (structureName: string, roundNumber: number, roundPosition: number): any =>
  all().find(
    (matchUp) =>
      !matchUp.collectionId &&
      matchUp.structureName === structureName &&
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition,
  );
const storedLines = (matchUpId: string): any[] =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.flatMap((structure: any) => structure.matchUps ?? [])
    .find((matchUp: any) => matchUp.matchUpId === matchUpId).tieMatchUps;
const decide = (matchUpId: string, outcome: any, params: any = {}): any =>
  playFixtureResult({ drawId, matchUpId, outcome, ...params });

function call(route: Route, matchUpId: string, outcome: any): any {
  const params = { drawId, matchUpId, outcome };
  if (route === 'direct') return tournamentEngine.setMatchUpStatus(params);
  return tournamentEngine.executionQueue([{ method: 'setMatchUpStatus', params }]);
}

function generate() {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawId,
        drawSize: 8,
        drawType: FEED_IN_CHAMPIONSHIP,
        eventType: TEAM,
        tieFormat: resolveTieFormat(DOMINANT_DUO),
      },
    ],
    setState: true,
  });
  generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId });
}

/** the Main R1P3 loser defaulted into the Consolation, waiting for an opponent there, and a line of that dual decided */
function waitingDualWithALineResult(lineOutcome: any) {
  generate();
  const source = dualAt('Main', 1, 3);
  const exit = { matchUpStatus: DEFAULTED, winningSide: 1 };
  expect(decide(source.matchUpId, exit, { propagateExitStatus: true }).success).toEqual(true);
  const waiting = dualAt('Consolation', 1, 2);
  // CONTROL: the dual waits on the exit, one team in it
  expect([waiting.matchUpStatus, waiting.winningSide]).toEqual([DEFAULTED, undefined]);
  expect(waiting.sides.filter((side: any) => side.participantId).length).toEqual(1);
  const lineId = waiting.tieMatchUps[1].matchUpId;
  expect(decide(lineId, lineOutcome).success).toEqual(true);
  expect(storedLines(waiting.matchUpId).find((line: any) => line.matchUpId === lineId).matchUpStatus).toEqual(
    lineOutcome.matchUpStatus,
  );
  return { sourceId: source.matchUpId, waitingId: waiting.matchUpId, lineId };
}

function expectNoResult(line: any) {
  expect(line.matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(line.winningSide).toBeUndefined();
  expect(checkScoreHasValue({ score: line.score })).toEqual(false);
  expect(line.matchUpStatusCode).toBeUndefined();
  expect(line.sideStatusCodes).toBeUndefined();
  expect(line.sideExitProvenance).toBeUndefined();
  expect(line.schedule?.scoredTime).toBeUndefined();
}

const lineResults = {
  'a WALKOVER won by the team present': { matchUpStatus: WALKOVER, winningSide: 1 },
  'a DOUBLE_WALKOVER': { matchUpStatus: DOUBLE_WALKOVER },
};

describe('a team departing from a dual', () => {
  it.each(
    (['direct', 'executionQueue'] as Route[]).flatMap((route) =>
      Object.entries(lineResults).map(([label, outcome]) => [route, label, outcome] as const),
    ),
  )('clears the lines of the dual it leaves (%s, %s)', (route, _label, lineOutcome) => {
    const { sourceId, waitingId, lineId } = waitingDualWithALineResult(lineOutcome);
    const modified: string[] = [];
    setSubscriptions({
      subscriptions: {
        [MODIFY_MATCHUP]: (notices: any[]) => notices.forEach((n) => modified.push(n.matchUp.matchUpId)),
      },
    });

    expect(call(route, sourceId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);

    // the team has left the Consolation dual: no side holds one
    const emptied = dualAt('Consolation', 1, 2);
    expect(emptied.sides.some((side: any) => side.participantId)).toEqual(false);
    // and the line took its result with it, announced
    for (const line of storedLines(waitingId)) expectNoResult(line);
    expect(modified).toContain(lineId);
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    expect(getInvariantViolations({ matchUps: all(), drawDefinition })).toEqual([]);
  });

  it('leaves the lines of a dual no team left untouched', () => {
    const { sourceId } = waitingDualWithALineResult(lineResults['a WALKOVER won by the team present']);
    const kept = dualAt('Main', 1, 1);
    const keptLineId = kept.tieMatchUps[0].matchUpId;
    expect(decide(keptLineId, { matchUpStatus: WALKOVER, winningSide: 2 }).success).toEqual(true);

    expect(decide(sourceId, { matchUpStatus: TO_BE_PLAYED }).success).toEqual(true);

    const line = storedLines(kept.matchUpId).find((candidate: any) => candidate.matchUpId === keptLineId);
    expect([line.matchUpStatus, line.winningSide]).toEqual([WALKOVER, 2]);
  });

  it('keeps a line recorded against a seat no team has reached yet, through a call that empties nothing', () => {
    const { waitingId, lineId } = waitingDualWithALineResult(lineResults['a WALKOVER won by the team present']);
    // another dual decided: nobody leaves the waiting dual
    expect(decide(dualAt('Main', 1, 1).matchUpId, { winningSide: 1 }).success).toEqual(true);

    const line = storedLines(waitingId).find((candidate: any) => candidate.matchUpId === lineId);
    expect([line.matchUpStatus, line.winningSide]).toEqual([WALKOVER, 1]);
  });

  it('keeps the lines of a dual whose empty seat is filled', () => {
    const { waitingId, lineId } = waitingDualWithALineResult(lineResults['a WALKOVER won by the team present']);
    // the Main R1P4 loser arrives in the waiting dual: a team arrives, none departs
    expect(decide(dualAt('Main', 1, 4).matchUpId, { winningSide: 1 }).success).toEqual(true);

    expect(dualAt('Consolation', 1, 2).sides.filter((side: any) => side.participantId).length).toEqual(2);
    const line = storedLines(waitingId).find((candidate: any) => candidate.matchUpId === lineId);
    expect([line.matchUpStatus, line.winningSide]).toEqual([WALKOVER, 1]);
  });
});
