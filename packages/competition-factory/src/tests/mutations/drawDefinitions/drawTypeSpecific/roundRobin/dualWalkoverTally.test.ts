import { setSubscriptions } from '@Global/state/globalState';
import { exitScoreLines } from '@Query/matchUps/exitScoreLines';
import { getStructureInconsistencies } from '@Query/drawDefinition/getStructureInconsistencies';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import {
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_ROUND_ROBIN_TALLY } from '@Constants/policyConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A TEAM DUAL IN A LEAGUE OR ROUND ROBIN, DECIDED BY WALKOVER OVER LINES ALREADY SCORED (found by randomized testing).
 * The dual's tally counted the scored lines' games and sets, and a line changed or cleared under a dual that keeps its
 * decision did not re-tally it. A walkover is tallied as a walkover, and every line write re-tallies the dual.
 */

const clearOutcome = {
  score: { scoreStringSide1: '', scoreStringSide2: '' },
  matchUpStatus: TO_BE_PLAYED,
  winningSide: undefined,
};

function leagueDraw() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ leagueProfiles: [{ teamsCount: 4 }], setState: true });
  const teamIds = tournamentEngine.getEvent({ drawId }).drawDefinition.entries.map((entry: any) => entry.participantId);
  const dual = tournamentEngine.allDrawMatchUps({ drawId, matchUpFilters: { roundNumbers: [1], matchUpTypes: [TEAM] } })
    .matchUps[0];
  for (const sideNumber of [1, 2]) {
    const assigned = tournamentEngine.assignMatchUpSideParticipant({
      participantId: teamIds[sideNumber - 1],
      matchUpId: dual.matchUpId,
      sideNumber,
      drawId,
    });
    expect(assigned.success).toEqual(true);
  }
  return drawId;
}

it('finishing a counted line under retirement adds its games to the team and standings', () => {
  const tieFormat = {
    winCriteria: { aggregateValue: true },
    collectionDefinitions: [
      {
        collectionId: 'singles',
        collectionName: 'Singles',
        matchUpType: 'SINGLES' as const,
        matchUpFormat: 'SET1-S:6/TB7',
        matchUpCount: 3,
        scoreValue: 1,
      },
    ],
  };
  const { drawId, readDual, lines, clearLine, decideDual, stored, refreshed } = setUp(
    () =>
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType: ROUND_ROBIN, eventType: TEAM_EVENT, drawSize: 4, tieFormat }],
        setState: true,
      }).drawIds[0],
  );
  const enter = (index: number, games: number) => {
    const completed = games === 6;
    const score = {
      sets: [{ setNumber: 1, side1Score: games, side2Score: 2, ...(completed && { winningSide: 1 as const }) }],
    };
    const outcome = {
      score,
      matchUpStatus: completed ? COMPLETED : IN_PROGRESS,
      ...(completed && { winningSide: 1 as const }),
    };
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: lines[index].matchUpId, outcome }).success).toBe(
      true,
    );
  };
  enter(0, 3);
  enter(1, 6);
  expect(decideDual(RETIRED).success).toBe(true);
  const before = stored();
  expect(readDual().score.scoreStringSide1).toBe('6-2');
  enter(0, 6);
  expect(readDual().score.scoreStringSide1).toBe('12-4');
  expect(stored()[0].tieMatchUpsWon).toBe(before[0].tieMatchUpsWon + 1);
  expect(refreshed()).toStrictEqual(stored());
  expect(clearLine(lines[1]).success).toBe(true);
  expect(readDual().score.scoreStringSide1).toBe('6-2');
  expect(stored()[0].tieMatchUpsWon).toBe(1);
  expect(refreshed()).toStrictEqual(stored());
});

it('keeps line wins under an inherited reported team format', () => {
  const { readDual, lines, scoreLine, decideDual, stored, refreshed } = setUp(() => {
    const drawId = roundRobinDraw();
    const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const draw = record.events[0].drawDefinitions[0];
    const inherited = draw.tieFormat ?? record.events[0].tieFormat;
    expect(inherited).toBeDefined();
    inherited.scoreSource = 'REPORTED';
    expect(tournamentEngine.setState(record).success).toBe(true);
    return drawId;
  });
  expect(readDual().tieFormat?.scoreSource).toBe('REPORTED');
  expect(scoreLine(lines[0], 2).success).toBe(true);
  expect(decideDual(DEFAULTED).success).toBe(true);
  expect(stored()[0].tieMatchUpsLost).toBe(1);
  expect(refreshed()).toStrictEqual(stored());
});

function roundRobinDraw() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN, eventType: TEAM_EVENT, drawSize: 4 }],
    setState: true,
  });
  return drawId;
}

function setUp(generate: () => string) {
  const drawId = generate();
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  const dual = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true, matchUpFilters: { matchUpTypes: [TEAM] } })
    .matchUps.find((matchUp: any) => matchUp.sides?.every((side: any) => side.participantId));
  const teamIds: string[] = dual.sides.map((side: any) => side.participantId);
  const lines = dual.tieMatchUps;

  const readDual = () =>
    tournamentEngine.allDrawMatchUps({ drawId, inContext: true, matchUpFilters: { matchUpIds: [dual.matchUpId] } })
      .matchUps[0];
  const scoreLine = (line: any, winningSide: number) =>
    tournamentEngine.setMatchUpStatus({
      outcome: mocksEngine.generateOutcome({ matchUpFormat: line.matchUpFormat, matchUpStatusProfile: {}, winningSide })
        .outcome,
      matchUpId: line.matchUpId,
      drawId,
    });
  const clearLine = (line: any) =>
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome: clearOutcome });
  const decideDual = (matchUpStatus: string) =>
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: dual.matchUpId,
      outcome: { matchUpStatus, winningSide: 1 },
    });

  // the tally each team's stored entry holds, and the one a refresh computes from the matchUps as they stand
  const stored = () => {
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const assignments = drawDefinition.structures.flatMap((structure: any) =>
      structure.structures
        ? structure.structures.flatMap((group: any) => group.positionAssignments)
        : structure.positionAssignments,
    );
    return teamIds.map((id) => counts(assignments.find((assignment: any) => assignment.participantId === id)?.tally));
  };
  const refreshed = () => {
    const { structures } = tournamentEngine.getEventData({ drawId, refreshResults: true }).eventData.drawsData[0];
    const results = structures.flatMap((structure: any) => structure.participantResults ?? []);
    return teamIds.map((id) => counts(results.find((result: any) => result.participantId === id)?.participantResult));
  };

  return { drawId, lines, readDual, scoreLine, clearLine, decideDual, stored, refreshed };
}

const counts = (tally: any) =>
  tally && {
    matchUpsWon: tally.matchUpsWon,
    matchUpsLost: tally.matchUpsLost,
    setsWon: tally.setsWon,
    setsLost: tally.setsLost,
    gamesWon: tally.gamesWon,
    gamesLost: tally.gamesLost,
    tieMatchUpsWon: tally.tieMatchUpsWon,
    tieMatchUpsLost: tally.tieMatchUpsLost,
    walkovers: tally.walkovers,
    defaults: tally.defaults,
  };

const walkoverTally = (won: boolean) => ({
  matchUpsWon: won ? 1 : 0,
  matchUpsLost: won ? 0 : 1,
  setsWon: 0,
  setsLost: 0,
  gamesWon: 0,
  gamesLost: 0,
  tieMatchUpsWon: 0,
  tieMatchUpsLost: 0,
  walkovers: won ? 0 : 1,
  defaults: 0,
});

function expectCheckersClean(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structural: any = getStructureInconsistencies({ drawDefinition });
  expect(structural.inconsistencies).toEqual([]);
  const integrity: any = getDrawInconsistencies({ drawDefinition, drawId });
  expect(integrity.inconsistencies ?? []).toEqual([]);
  expect(integrity.valid).not.toEqual(false);
}

describe.each([
  ['league', leagueDraw],
  ['round robin', roundRobinDraw],
])('%s: a TEAM dual decided by WALKOVER over scored lines', (_name, generate) => {
  it('is tallied as a walkover, without the lines', () => {
    const { drawId, lines, readDual, scoreLine, decideDual, stored, refreshed } = setUp(generate);

    expect(scoreLine(lines[0], 2).success).toEqual(true);
    expect(scoreLine(lines[1], 2).success).toEqual(true);
    expect(stored()[0].gamesWon + stored()[0].gamesLost).toBeGreaterThan(0);

    expect(decideDual(WALKOVER).success).toEqual(true);
    const dual = readDual();
    expect(dual.matchUpStatus).toEqual(WALKOVER);
    expect(dual.winningSide).toEqual(1);
    // the lines keep their scores; the tally does not read them
    expect(dual.tieMatchUps.filter((line: any) => line.score?.sets?.length).length).toEqual(2);

    expect(stored()).toEqual([walkoverTally(true), walkoverTally(false)]);
    expect(refreshed()).toEqual(stored());
    expectCheckersClean(drawId);
  });

  it('a line scored, changed or cleared under the walkover leaves a walkover tally, re-tallied', () => {
    const { drawId, lines, scoreLine, clearLine, decideDual, stored, refreshed } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toEqual(true);
    expect(decideDual(WALKOVER).success).toEqual(true);

    for (const write of [() => scoreLine(lines[1], 1), () => scoreLine(lines[0], 1), () => clearLine(lines[0])]) {
      expect(write().success).toEqual(true);
      expect(stored()).toEqual([walkoverTally(true), walkoverTally(false)]);
      expect(refreshed()).toEqual(stored());
      expectCheckersClean(drawId);
    }
  });

  it('refreshes an older stored tally on clearing an unplayed line under a walkover', () => {
    const { readDual, lines, scoreLine, clearLine, decideDual, stored, refreshed } = setUp(generate);
    const assignments = (record: any) =>
      record.events[0].drawDefinitions[0].structures
        .flatMap((structure: any) => structure.structures ?? [structure])
        .flatMap((group: any) => group.positionAssignments);
    expect(scoreLine(lines[0], 2).success).toBe(true);
    const earlier = assignments(structuredClone(tournamentEngine.getTournament().tournamentRecord));
    expect(decideDual(WALKOVER).success).toBe(true);
    const expected = refreshed();
    // Load a record whose standings still include the line played before the walkover.
    const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    for (const seat of assignments(record)) {
      const old = earlier.find((row: any) => row.participantId === seat.participantId);
      if (old?.tally) seat.tally = old.tally;
    }
    expect(tournamentEngine.setState(record).success).toBe(true);
    expect(stored()[0].tieMatchUpsLost).toBe(1);
    const held = readDual();
    const notices: any[] = [];
    setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: (items: any[]) => notices.push(...items) } });
    try {
      expect(clearLine(lines[1]).success).toBe(true);
      expect(stored()).toStrictEqual(expected);
      expect(refreshed()).toStrictEqual(expected);
      expect(notices).toHaveLength(1);
      expect(readDual().matchUpStatus).toBe(WALKOVER);
      expect(readDual().score).toStrictEqual(held.score);
      expect(readDual().tieMatchUps[0].score).toStrictEqual(held.tieMatchUps[0].score);
      expect(clearLine(lines[1]).success).toBe(true);
      expect(notices).toHaveLength(1);
    } finally {
      setSubscriptions({ subscriptions: {} });
    }
  });

  it.each([WALKOVER, DOUBLE_WALKOVER])(
    'holds no points under %s, then counts the standing lines on a change or clear',
    (status) => {
      let result: ReturnType<typeof mocksEngine.generateOutcome>['outcome'];
      const run = (action: 'default' | 'clear' | 'fresh') => {
        const { drawId, readDual, lines, decideDual, stored, refreshed } = setUp(generate);
        result ??= mocksEngine.generateOutcome({
          matchUpFormat: lines[0].matchUpFormat,
          matchUpStatusProfile: {},
          winningSide: 2,
        }).outcome;
        expect(
          tournamentEngine.setMatchUpStatus({
            drawId,
            matchUpId: lines[0].matchUpId,
            outcome: structuredClone(result),
          }).success,
        ).toBe(true);
        const played = stored();
        const score = structuredClone(readDual().score);
        const lineScore = structuredClone(readDual().tieMatchUps[0].score);
        if (action !== 'fresh') {
          const matchUpId = readDual().matchUpId;
          const outcome = { matchUpStatus: status, ...(status === WALKOVER && { winningSide: 1 }) };
          expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
          expect(readDual().score?.sets).toBeUndefined();
          expect(exitScoreLines(readDual())).toBeUndefined();
          expect(stored()[0]).toMatchObject({
            tieMatchUpsWon: 0,
            tieMatchUpsLost: 0,
            setsWon: 0,
            setsLost: 0,
            gamesWon: 0,
            gamesLost: 0,
          });
          expect(stored()).toStrictEqual(refreshed());
          if (action === 'clear') {
            expect(
              tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: TO_BE_PLAYED } })
                .success,
            ).toBe(true);
            expect(readDual().score).toStrictEqual(score);
            expect(stored()).toStrictEqual(played);
          }
        }
        if (action !== 'clear') {
          expect(decideDual(DEFAULTED).success).toBe(true);
          expect(readDual().matchUpStatus).toBe(DEFAULTED);
          expect(readDual().score).toStrictEqual(score);
          expect(stored()[0].tieMatchUpsLost).toBe(1);
        }
        expect(readDual().tieMatchUps[0].score).toStrictEqual(lineScore);
        expect(stored()).toStrictEqual(refreshed());
        return stored();
      };
      run('clear');
      expect(run('default')).toEqual(run('fresh'));
    },
  );

  it('counts later lines when the same default is entered with manual scoring', () => {
    const { drawId, readDual, lines, scoreLine, decideDual, stored, refreshed } = setUp(generate);
    expect(decideDual(DEFAULTED).success).toBe(true);
    expect(scoreLine(lines[0], 2).success).toBe(true);
    expect(stored()[0].tieMatchUpsLost).toBe(0);
    expect(stored()).toStrictEqual(refreshed());
    const matchUpId = readDual().matchUpId;
    const outcome = { matchUpStatus: DEFAULTED, winningSide: 1 };
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome, disableAutoCalc: true }).success).toBe(true);
    expect(stored()[0].tieMatchUpsLost).toBe(1);
    expect(stored()).toStrictEqual(refreshed());
    expect(scoreLine(lines[0], 1).success).toBe(true);
    expect(stored()[0].tieMatchUpsWon).toBe(1);
    expect(stored()).toStrictEqual(refreshed());
  });

  it('keeps the score and the counted lines together on cancellation', () => {
    const { drawId, readDual, lines, scoreLine, decideDual, stored, refreshed } = setUp(generate);
    expect(scoreLine(lines[0], 1).success).toBe(true);
    expect(decideDual(DEFAULTED).success).toBe(true);
    expect(scoreLine(lines[1], 2).success).toBe(true);
    expect(exitScoreLines(readDual())).toStrictEqual([lines[0].matchUpId]);
    const earlier = structuredClone(readDual().score);
    const cancelled = tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: readDual().matchUpId,
      outcome: { matchUpStatus: CANCELLED },
    });
    expect(cancelled.success).toBe(true);
    const held = structuredClone(readDual().score);
    // A positive aggregate survives the cancellation. A scoreless team has no points to carry.
    const counted = earlier?.sets?.[0]?.side1Score > 0;
    if (counted) expect(held).toStrictEqual(earlier);
    else expect(held?.sets).toBeUndefined();
    const ids = counted ? [lines[0].matchUpId] : undefined;
    expect(exitScoreLines(readDual())).toStrictEqual(ids);
    expect(stored()).toStrictEqual(refreshed());
    const tally = stored();
    expect(scoreLine(lines[1], 1).success).toBe(true);
    expect(readDual().score).toStrictEqual(held);
    expect(exitScoreLines(readDual())).toStrictEqual(ids);
    expect(stored()).toStrictEqual(tally);
    expect(refreshed()).toStrictEqual(tally);
  });

  it('counts a corrected earlier line with its current result', () => {
    const { readDual, lines, scoreLine, clearLine, decideDual, stored, refreshed } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toBe(true);
    expect(decideDual(DEFAULTED).success).toBe(true);
    expect(stored()[0].tieMatchUpsLost).toBe(1);
    expect(scoreLine(lines[1], 2).success).toBe(true);
    expect(scoreLine(lines[0], 1).success).toBe(true);
    expect(readDual().tieMatchUps[0].winningSide).toBe(1);
    expect(stored()[0]).toMatchObject({ tieMatchUpsWon: 1, tieMatchUpsLost: 0 });
    expect(refreshed()).toStrictEqual(stored());
    expect(clearLine(lines[0]).success).toBe(true);
    expect(stored()[0]).toMatchObject({ tieMatchUpsWon: 0, tieMatchUpsLost: 0 });
    expect(refreshed()).toStrictEqual(stored());
  });
  it('a new retirement counts the lines that stand when it is entered', () => {
    const { lines, scoreLine, decideDual, stored, refreshed, readDual } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toBe(true);
    expect(decideDual(DEFAULTED).success).toBe(true);
    expect(scoreLine(lines[1], 1).success).toBe(true);
    expect(decideDual(RETIRED).success).toBe(true);
    expect(exitScoreLines(readDual())).toBeUndefined();
    expect(stored()[0]).toMatchObject({ tieMatchUpsWon: 1, tieMatchUpsLost: 1 });
    expect(refreshed()).toStrictEqual(stored());
  });
  it('does not attribute later line wins to a stored retirement score with no contributing lines', () => {
    const { drawId, readDual, lines, scoreLine, decideDual, stored, refreshed } = setUp(generate);
    expect(decideDual(RETIRED).success).toBe(true);
    const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const teamId = readDual().matchUpId;
    const dual = record.events[0].drawDefinitions[0].structures
      .flatMap((structure: any) => structure.structures ?? [structure])
      .flatMap((group: any) => group.matchUps ?? [])
      .find((match: any) => match.matchUpId === teamId);
    dual.score = { scoreStringSide1: '1-0', scoreStringSide2: '0-1', sets: [{ side1Score: 1, side2Score: 0 }] };
    expect(tournamentEngine.setState(record).success).toBe(true);
    const before = stored();
    expect(scoreLine(lines[0], 2).success).toBe(true);
    expect(readDual().score.scoreStringSide1).toBe('1-0');
    expect(exitScoreLines(readDual())).toStrictEqual([]);
    expect(stored()).toStrictEqual(before);
    expect(refreshed()).toStrictEqual(before);
    expect(tournamentEngine.setState(structuredClone(tournamentEngine.getTournament().tournamentRecord)).success).toBe(
      true,
    );
    expect(exitScoreLines(readDual())).toStrictEqual([]);
    expect(refreshed()).toStrictEqual(before);
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: lines[0].matchUpId, outcome: clearOutcome }).success,
    ).toBe(true);
    expect(readDual().score.scoreStringSide1).toBe('1-0');
    expect(exitScoreLines(readDual())).toBeUndefined();
    expect(refreshed()).toStrictEqual(before);
  });
  it('reads both forms of the manual flag when tallying a team default', () => {
    const { readDual, lines, scoreLine } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toBe(true);
    const { disableAutoCalc: _manual, score: _score, ...team } = readDual();
    const tally = (flag: object) =>
      tournamentEngine.getParticipantResults({
        matchUps: [{ ...team, matchUpStatus: DEFAULTED, winningSide: 1, ...flag }],
      }).participantResults;
    const manual = tally({ disableAutoCalc: true });
    expect(manual[team.sides[0].participantId].tieMatchUpsLost).toBe(1);
    expect(tally({ _disableAutoCalc: true })).toStrictEqual(manual);
  });
  it.each([false, true])('leaves later lines out of the default tally with walkover exclusion %s', (exclude) => {
    const { drawId, readDual, lines, scoreLine, clearLine, decideDual, stored, refreshed } = setUp(generate);
    const policyDefinitions = {
      [POLICY_TYPE_ROUND_ROBIN_TALLY]: { excludeMatchUpStatuses: exclude ? [WALKOVER] : [] },
    };
    expect(tournamentEngine.attachPolicies({ policyDefinitions }).success).toBe(true);
    expect(scoreLine(lines[0], 2).success).toBe(true);
    expect(decideDual(DEFAULTED).success).toBe(true);
    const before = stored();
    expect(before[0]).toMatchObject({ tieMatchUpsWon: 0, tieMatchUpsLost: 1 });
    expect(refreshed()).toEqual(before);
    expect(scoreLine(lines[1], 1).success).toBe(true);
    expect(readDual().tieMatchUps[1].winningSide).toBe(1);
    expect(stored()).toEqual(before);
    expect(refreshed()).toEqual(before);
    expect(clearLine(lines[0]).success).toBe(true);
    expect(stored()[0]).toMatchObject({ tieMatchUpsWon: 0, tieMatchUpsLost: 0, gamesLost: 0, setsLost: 0 });
    expect(refreshed()).toEqual(stored());
    expectCheckersClean(drawId);
  });

  it('clearing a line under a dual that keeps its decision re-tallies the dual', () => {
    // a DEFAULTED dual was played until the default: its lines count, so a cleared line changes the tally
    const { drawId, lines, scoreLine, clearLine, decideDual, stored, refreshed } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toEqual(true);
    expect(scoreLine(lines[1], 1).success).toEqual(true);
    expect(decideDual(DEFAULTED).success).toEqual(true);
    const decided = stored();
    expect(decided[0].tieMatchUpsWon).toEqual(1);
    expect(decided[0].tieMatchUpsLost).toEqual(1);
    expect(refreshed()).toEqual(decided);

    expect(clearLine(lines[0]).success).toEqual(true);
    const cleared = stored();
    expect(cleared[0].tieMatchUpsLost).toEqual(0);
    expect(cleared[0].tieMatchUpsWon).toEqual(1);
    expect(cleared[1].defaults).toEqual(1);
    expect(refreshed()).toEqual(cleared);
    expectCheckersClean(drawId);

    expect(clearLine(lines[1]).success).toEqual(true);
    expect(stored()[0]).toMatchObject({ tieMatchUpsWon: 0, tieMatchUpsLost: 0, setsWon: 0, gamesWon: 0 });
    expect(refreshed()).toEqual(stored());
    expectCheckersClean(drawId);
  });

  it('excludeMatchUpStatuses: WALKOVER excludes the dual as it excludes any walkover', () => {
    const { lines, readDual, scoreLine, decideDual } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toEqual(true);
    expect(decideDual(WALKOVER).success).toEqual(true);
    const dual = readDual();
    const teamIds = dual.sides.map((side: any) => side.participantId);

    const tally = (excludeMatchUpStatuses: string[]) => {
      const result: any = tournamentEngine.tallyParticipantResults({
        policyDefinitions: { [POLICY_TYPE_ROUND_ROBIN_TALLY]: { excludeMatchUpStatuses } },
        matchUps: [dual],
      });
      expect(result.error).toBeUndefined();
      return teamIds.map((id: string) => counts(result.participantResults[id]));
    };
    expect(tally([])).toEqual([walkoverTally(true), walkoverTally(false)]);
    expect(tally([WALKOVER]).every((entry: any) => !entry || entry.matchUpsWon + entry.matchUpsLost === 0)).toEqual(
      true,
    );
  });

  it('a refused write leaves the record byte-identical', () => {
    const { lines, scoreLine, decideDual, drawId } = setUp(generate);
    expect(scoreLine(lines[0], 2).success).toEqual(true);
    expect(decideDual(WALKOVER).success).toEqual(true);

    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
    const refused = tournamentEngine.setMatchUpStatus({
      outcome: { winningSide: 3 },
      matchUpId: lines[1].matchUpId,
      drawId,
    });
    expect(refused.error).toBeDefined();
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  });
});
