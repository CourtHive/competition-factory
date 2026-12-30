import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import {
  COMPASS,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import {
  CANCELLED,
  DEAD_RUBBER,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
  IN_PROGRESS,
} from '@Constants/matchUpStatusConstants';
import { CANNOT_CHANGE_WINNING_SIDE, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'a-played-line-holds-both-teams';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const FIRST = ['Main', 'East'];
const NEXT = ['Consolation', 'West'];
const CLEAR: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const dual = (structures: string[], roundPosition: number) =>
  defined(
    duals().find(
      (m) => structures.includes(m.structureName ?? '') && m.roundNumber === 1 && m.roundPosition === roundPosition,
    ),
  );
const meeting = () => dual(NEXT, 1);
const call = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  playFixtureResult({ matchUpId, outcome, drawId, propagateExitStatus });
const enter = (...args: Parameters<typeof call>) => expect(call(...args).success).toBe(true);

/** the losers of two matches meet: the first by a walkover carried there, the second beaten; one line is entered */
function metUnderAWalkover(drawType: string, line?: MatchUpOutcome) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });

  generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  const [first, second] = [dual(FIRST, 1).matchUpId, dual(FIRST, 2).matchUpId];
  enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
  enter(second, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
  expect(meeting().winningSide).toBeDefined();
  const lineId = defined(meeting().tieMatchUps?.[0]).matchUpId;
  if (line) enter(lineId, line);
  return { first, second, lineId };
}
const offered = (matchUpId: string) => {
  const { validActions, withheldActions } = engine.matchUpActions({ matchUpId, drawId });
  return {
    clear: !!validActions?.some(({ type }) => type === CLEAR_SCORE),
    withheld: withheldActions?.find(({ type }) => type === CLEAR_SCORE)?.code,
  };
};

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, COMPASS])('%s', (drawType) => {
  it('a played line keeps both teams where a carried walkover decides the match', () => {
    const { first, second, lineId } = metUnderAWalkover(drawType, { winningSide: 1 });
    const { tournamentRecord: before } = engine.getTournament();
    for (const id of [first, second]) {
      const cleared = call(id, CLEAR);
      expect(cleared.error).toEqual(RESULTS_DOWNSTREAM);
      expect(cleared.context?.blockingMatchUpId).toBe(meeting().matchUpId);
      expect(offered(id)).toEqual({ clear: false, withheld: RESULTS_DOWNSTREAM.code });
      expect(
        engine.setMatchUpStatus({ drawId, matchUpId: id, disableAutoCalc: true, outcome: { winningSide: 2 } }).error,
      ).toEqual(CANNOT_CHANGE_WINNING_SIDE);
      expect(call(id, { matchUpStatus: WALKOVER, winningSide: 2 }, true).error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    }
    expect(call(second, { matchUpStatus: DOUBLE_WALKOVER }).error).toBeDefined();
    expect(engine.getTournament().tournamentRecord).toEqual(before);

    // the line is cleared first, and everything can change again
    enter(lineId, CLEAR);
    expect(offered(second)).toEqual({ clear: true, withheld: undefined });
    enter(second, { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(second, CLEAR);
    enter(first, CLEAR);
    expect(duals().every(({ winningSide }) => !winningSide)).toBe(true);
  });

  it('calls that leave both teams in place are accepted', () => {
    const { first, second } = metUnderAWalkover(drawType, { winningSide: 1 });
    const teams = () => meeting().sides?.map((side) => side.participantId);
    const before = teams();
    enter(second, { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(second, { winningSide: 1 });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    expect(teams()).toEqual(before);
    expect(defined(meeting().tieMatchUps?.[0]).winningSide).toBe(1);
  });

  it.each([undefined, { matchUpStatus: CANCELLED }, { matchUpStatus: DEAD_RUBBER }] as (MatchUpOutcome | undefined)[])(
    'a line that was not played holds nobody: %o',
    (line) => {
      const { first, second } = metUnderAWalkover(drawType, line);
      enter(second, { matchUpStatus: WALKOVER, winningSide: 2 });
      expect(offered(second).clear).toBe(true);
      enter(second, CLEAR);
      enter(first, CLEAR);
    },
  );
});

it('a line played where two carried walkovers met past byes stands when either is withdrawn', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 8,
        participantsCount: 6,
        drawType: FIRST_ROUND_LOSER_CONSOLATION,
        drawId,
        tieFormat,
        eventType: TEAM,
      } as any,
    ],
    nonRandom: 1,
    setState: true,
  });
  attachTeamLineUps(drawId);
  // byes stand in the first and last matches, so both losers pass a bye and meet
  const [upper, lower] = [dual(FIRST, 2).matchUpId, dual(FIRST, 3).matchUpId];
  const met = () => defined(duals().find((m) => m.structureName === 'Consolation' && m.roundNumber === 2));
  enter(lower, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
  enter(upper, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
  expect(met().matchUpStatus).toBe(DOUBLE_WALKOVER);
  enter(defined(met().tieMatchUps?.[2]).matchUpId, { winningSide: 1 }, true);
  const teams = met().sides?.map((side) => side.participantId);
  const inProgress = () => {
    expect([met().matchUpStatus, met().winningSide]).toEqual([IN_PROGRESS, undefined]);
    expect(met().score?.sets?.[0]).toMatchObject({ side1Score: 1, side2Score: 0 });
    expect(met().sides?.map((side) => side.participantId)).toEqual(teams);
  };
  expect(met().matchUpStatus).toBe(DOUBLE_WALKOVER);
  enter(lower, { winningSide: 1 });
  expect(met().matchUpStatus).toBe(WALKOVER);
  expect(met().tieMatchUps?.[2].winningSide).toBe(1);
  enter(upper, { winningSide: 1 });
  inProgress();
});
