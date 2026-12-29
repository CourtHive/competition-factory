import { getStructureInconsistencies } from '@Query/drawDefinition/getStructureInconsistencies';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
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
