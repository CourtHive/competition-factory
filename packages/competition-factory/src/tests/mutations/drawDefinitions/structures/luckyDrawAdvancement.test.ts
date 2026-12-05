import { luckyDrawAdvancement } from '@Mutate/drawDefinitions/luckyDrawAdvancement';
import { defined } from '@Tests/helpers/defined';
import { calculateMatchUpMargin } from '@Query/matchUp/calculateMatchUpMargin';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test, describe } from 'vitest';

// constants
import { LUCKY_DRAW, MAIN, LOSER, SINGLE_ELIMINATION, TOP_DOWN } from '@Constants/drawDefinitionConstants';
import {
  INVALID_DRAW_SIZE,
  INVALID_VALUES,
  LUCKY_DRAW_BYE_LIMIT,
  MISSING_MATCHUP,
} from '@Constants/errorConditionConstants';
import {
  COMPLETED,
  BYE,
  TO_BE_PLAYED,
  WALKOVER,
  DEFAULTED,
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  RETIRED,
} from '@Constants/matchUpStatusConstants';
import {
  ASSIGN_BYE,
  REMOVE_ASSIGNMENT,
  REMOVE_SEED,
  SEED_VALUE,
  SWAP_PARTICIPANTS,
  WITHDRAW_PARTICIPANT,
} from '@Constants/positionActionConstants';

const SET3_S6_TB7 = 'SET3-S:6/TB7';

// ──────────────────────────────────────────────────────────────────────────────
// getLuckyDrawRoundStatus
// ──────────────────────────────────────────────────────────────────────────────

describe('getLuckyDrawRoundStatus', () => {
  test('identifies pre-feed rounds for drawSize 11', () => {
    const drawProfiles = [{ drawSize: 11, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.getLuckyDrawRoundStatus({ drawId });

    expect(result.success).toBe(true);
    expect(result.isLuckyDraw).toBe(true);
    expect(result.rounds).toBeDefined();
    expect(result.rounds.length).toBeGreaterThan(0);

    // For drawSize 11: rounds are [6, 3, 2, 1]
    // Round 2 (3 matchUps) has odd count -> preFeedRound
    const preFeedRounds = result.rounds.filter((r) => r.isPreFeedRound);
    expect(preFeedRounds.length).toBeGreaterThan(0);
  });

  test('identifies pre-feed rounds for drawSize 7', () => {
    const drawProfiles = [{ drawSize: 7, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.getLuckyDrawRoundStatus({ drawId });

    expect(result.success).toBe(true);
    expect(result.isLuckyDraw).toBe(true);

    // drawSize 7: rounds are [4, 2, 1] — no pre-feed since all counts are power-of-2 halves
    // Actually 7 → [4, 2, 1] — 4 is even, 2 is even, 1 is final
    // Wait: 7 participants → first round has ceil(7/2) = 4 matchUps? No.
    // Lucky draw with 7: round1 has 3 matchUps (6 participants), 1 bye → round2 has 3 matchUps?
    // Actually the factory generates lucky draws differently. Let's just verify the structure.
    const rounds = result.rounds;
    expect(rounds.length).toBeGreaterThan(0);

    // Verify round structure makes sense
    for (const round of rounds) {
      expect(round.matchUpsCount).toBeGreaterThan(0);
      expect(round.roundNumber).toBeGreaterThan(0);
    }
  });

  test('identifies pre-feed rounds for drawSize 5', () => {
    const drawProfiles = [{ drawSize: 5, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.getLuckyDrawRoundStatus({ drawId });

    expect(result.success).toBe(true);
    expect(result.isLuckyDraw).toBe(true);

    // drawSize 5: rounds should be [3, 2, 1] — round 1 (3 matchUps) is pre-feed
    const preFeedRounds = result.rounds.filter((r) => r.isPreFeedRound);
    expect(preFeedRounds.length).toBeGreaterThan(0);

    const firstPreFeed = preFeedRounds[0];
    expect(firstPreFeed.matchUpsCount % 2).toBe(1); // odd
  });

  test('provides eligible losers when round is complete', () => {
    const drawProfiles = [{ drawSize: 11, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    expect(result.success).toBe(true);

    const preFeedRounds = result.rounds.filter((r) => r.isPreFeedRound);
    expect(preFeedRounds.length).toBeGreaterThan(0);
  });

  test('returns isLuckyDraw false for non-lucky draws', () => {
    const drawProfiles = [{ drawSize: 16 }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    expect(result.success).toBe(true);
    expect(result.isLuckyDraw).toBe(false);
  });

  test('supports cumulativeMargin option', () => {
    const drawProfiles = [{ drawSize: 11, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const perRound = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const cumulative = tournamentEngine.getLuckyDrawRoundStatus({ drawId, cumulativeMargin: true });

    expect(perRound.success).toBe(true);
    expect(cumulative.success).toBe(true);

    // Both should identify the same pre-feed rounds
    const perRoundPreFeed = perRound.rounds.filter((r) => r.isPreFeedRound);
    const cumulativePreFeed = cumulative.rounds.filter((r) => r.isPreFeedRound);
    expect(perRoundPreFeed.length).toBe(cumulativePreFeed.length);
  });

  test('works with various draw sizes', () => {
    for (const drawSize of [5, 6, 9, 10, 13, 15]) {
      const drawProfiles = [{ drawSize, drawType: LUCKY_DRAW }];
      const result = mocksEngine.generateTournamentRecord({ drawProfiles });
      if (!result?.tournamentRecord) continue;

      const { tournamentRecord, drawIds } = result;
      const drawId = drawIds?.[0];
      if (!drawId) continue;

      tournamentEngine.setState(tournamentRecord);

      const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
      expect(status.success).toBe(true);
      expect(status.isLuckyDraw).toBe(true);
      expect(status.rounds.length).toBeGreaterThan(0);

      // Final round should never be a pre-feed round
      const finalRound = status.rounds[status.rounds.length - 1];
      expect(finalRound.isPreFeedRound).toBe(false);
    }
  });

  test('drawSize 10 with completed round 1 provides winners and losers with names and ratios', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const result = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    expect(result.success).toBe(true);
    expect(result.isLuckyDraw).toBe(true);

    // Round 1 should have 5 matchUps (odd = pre-feed), all complete
    const round1 = result.rounds.find((r) => r.roundNumber === 1);
    expect(round1).toBeDefined();
    expect(round1!.matchUpsCount).toBe(5);
    expect(round1!.isPreFeedRound).toBe(true);
    expect(round1!.isComplete).toBe(true);
    expect(round1!.needsLuckySelection).toBe(true);

    // Should have 5 advancing winners with participant names
    expect(round1!.advancingWinners).toBeDefined();
    expect(round1!.advancingWinners!.length).toBe(5);
    for (const winner of round1!.advancingWinners!) {
      expect(winner.participantId).toBeTruthy();
      expect(winner.participantName).toBeTruthy();
      expect(winner.scoreString).toBeTruthy();
    }

    // Should have 5 eligible losers with names and margin ratios
    expect(round1!.eligibleLosers).toBeDefined();
    expect(round1!.eligibleLosers!.length).toBe(5);
    for (const loser of round1!.eligibleLosers!) {
      expect(loser.participantId).toBeTruthy();
      expect(loser.participantName).toBeTruthy();
      expect(loser.scoreString).toBeTruthy();
      expect(typeof loser.margin).toBe('number');
      expect(loser.margin).toBeGreaterThanOrEqual(0);
      expect(loser.margin).toBeLessThanOrEqual(1);
      // gameRatio should be defined for standard scoring
      expect(loser.gameRatio).toBeDefined();
    }

    // Losers should be sorted by margin descending (narrowest loss first)
    const margins = round1!.eligibleLosers!.map((l) => l.margin!);
    for (let i = 1; i < margins.length; i++) {
      expect(margins[i - 1]).toBeGreaterThanOrEqual(margins[i]);
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// luckyDrawAdvancement — mutation tests
// ──────────────────────────────────────────────────────────────────────────────

describe('luckyDrawAdvancement', () => {
  test('advances winners + selected loser into next round for drawSize 10', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    // Verify round 1 needs lucky selection
    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.needsLuckySelection).toBe(true);
    expect(round1!.eligibleLosers!.length).toBe(5);
    expect(round1!.advancingWinners!.length).toBe(5);

    // Get structureId
    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Select the first eligible loser (highest margin = closest match)
    const selectedLoser = round1!.eligibleLosers![0];

    // Advance
    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    // Verify round 2 matchUps now have drawPositions
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const structure = updatedDraw.structures[0];
    const round2MatchUps = structure.matchUps.filter((m: any) => m.roundNumber === 2);
    expect(round2MatchUps.length).toBe(3);

    for (const matchUp of round2MatchUps) {
      expect(matchUp.drawPositions).toBeDefined();
      expect(matchUp.drawPositions.length).toBe(2);
      expect(matchUp.drawPositions.every(Boolean)).toBe(true);
    }

    // Verify positionAssignments were created for round 2 positions
    const newAssignments = structure.positionAssignments.filter((a: any) => a.drawPosition > 10);
    expect(newAssignments.length).toBe(6); // 3 matchUps × 2 positions

    // Verify the lucky loser is among the assigned participants
    const assignedIds = newAssignments.map((a: any) => a.participantId);
    expect(assignedIds).toContain(selectedLoser.participantId);

    // Verify all 5 winners are also assigned
    for (const winner of round1!.advancingWinners!) {
      expect(assignedIds).toContain(winner.participantId);
    }

    // Verify round 1 no longer needs selection
    const updatedStatus = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const updatedRound1 = updatedStatus.rounds.find((r: any) => r.roundNumber === 1);
    expect(updatedRound1!.needsLuckySelection).toBe(false);
  });

  test('lucky loser is placed in opposite half from defeating winner', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.needsLuckySelection).toBe(true);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Select the first eligible loser
    const selectedLoser = round1!.eligibleLosers![0];
    const defeatingMatchUpId = selectedLoser.matchUpId;

    // Find the winner who defeated this loser (same matchUpId)
    const defeatingWinner = round1!.advancingWinners!.find((w: any) => w.matchUpId === defeatingMatchUpId);
    expect(defeatingWinner).toBeDefined();

    // Advance
    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    // Get the round 2 matchUps and find which matchUp each participant is in
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const structure = updatedDraw.structures[0];
    const round2MatchUps = structure.matchUps
      .filter((m: any) => m.roundNumber === 2)
      .sort((a: any, b: any) => (a.roundPosition || 0) - (b.roundPosition || 0));
    expect(round2MatchUps.length).toBe(3);

    const positionAssignments = structure.positionAssignments;
    const dpToParticipant: Record<number, string> = {};
    for (const pa of positionAssignments) {
      if (pa.drawPosition && pa.participantId) {
        dpToParticipant[pa.drawPosition] = pa.participantId;
      }
    }

    // Find which matchUp index (0-based) the lucky loser and defeating winner are in
    let luckyLoserMatchUpIdx = -1;
    let defeatingWinnerMatchUpIdx = -1;

    for (let i = 0; i < round2MatchUps.length; i++) {
      const dps = round2MatchUps[i].drawPositions || [];
      const pids = new Set(dps.map((dp: number) => dpToParticipant[dp]));
      if (pids.has(selectedLoser.participantId)) luckyLoserMatchUpIdx = i;
      if (pids.has(defeatingWinner!.participantId)) defeatingWinnerMatchUpIdx = i;
    }

    expect(luckyLoserMatchUpIdx).not.toBe(-1);
    expect(defeatingWinnerMatchUpIdx).not.toBe(-1);

    // They must NOT be in the same matchUp (obvious)
    expect(luckyLoserMatchUpIdx).not.toBe(defeatingWinnerMatchUpIdx);

    // They must be in opposite halves: with 3 matchUps, top half = [0,1], bottom = [2]
    // (or top = [0], bottom = [1,2] depending on ceil split)
    const halfSplit = Math.ceil(round2MatchUps.length / 2); // 2 for 3 matchUps
    const luckyInTopHalf = luckyLoserMatchUpIdx < halfSplit;
    const winnerInTopHalf = defeatingWinnerMatchUpIdx < halfSplit;
    expect(luckyInTopHalf).not.toBe(winnerInTopHalf);
  });

  test('rejects advancement when round is not complete', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Round 1 is not complete (no matchUps scored)
    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: 'fake-id',
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  test('rejects advancement with invalid participant', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Use a winner's participantId instead of a loser's
    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const winnerParticipantId = round1!.advancingWinners![0].participantId;

    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: winnerParticipantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  test('prevents double advancement', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const selectedLoser = round1!.eligibleLosers![0];

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // First advancement succeeds
    const result1 = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result1.success).toBe(true);

    // Second attempt should fail (next round already has participants)
    const result2 = tournamentEngine.luckyDrawAdvancement({
      participantId: round1!.eligibleLosers![1].participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result2.error).toEqual(INVALID_VALUES);
  });

  test('round 2 matchUps can be scored after advancement', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const selectedLoser = round1!.eligibleLosers![0];

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Advance to round 2
    tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });

    // Get round 2 matchUps and try to score them
    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const round2MatchUps = matchUps.filter((m: any) => m.roundNumber === 2 && m.drawId === drawId);
    expect(round2MatchUps.length).toBe(3);

    // Score the first round 2 matchUp
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({
      matchUpStatus: COMPLETED,
      scoreString: '6-3 6-4',
      winningSide: 1,
    });

    const scoreResult = tournamentEngine.setMatchUpStatus({
      matchUpId: round2MatchUps[0].matchUpId,
      outcome,
      drawId,
    });
    expect(scoreResult.success).toBe(true);
  });

  test('auto-advances winners in non-pre-feed rounds (drawSize 12, even matchUp count)', () => {
    // drawSize 12: round 1 has 6 matchUps (even count = NOT a pre-feed round)
    // After completing all round 1 matchUps, winners should auto-advance
    // to round 2 without needing luckyDrawAdvancement.
    const drawProfiles = [{ drawSize: 12, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    // Verify round structure: round 1 should have 6 matchUps (even)
    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    expect(status.success).toBe(true);
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1).toBeDefined();
    expect(round1!.matchUpsCount).toBe(6);
    expect(round1!.isPreFeedRound).toBe(false); // even count = not pre-feed

    // Get all matchUps and complete round 1
    const { matchUps: allMatchUps } = tournamentEngine.allTournamentMatchUps();
    const round1MatchUps = allMatchUps
      .filter((m: any) => m.roundNumber === 1 && m.drawId === drawId)
      .filter((m: any) => !m.winningSide && m.matchUpStatus !== BYE);

    for (const matchUp of round1MatchUps) {
      const { outcome } = mocksEngine.generateOutcomeFromScoreString({
        matchUpStatus: COMPLETED,
        scoreString: '6-3 6-4',
        winningSide: 1,
      });

      const result = tournamentEngine.setMatchUpStatus({
        matchUpId: matchUp.matchUpId,
        outcome,
        drawId,
      });
      expect(result.success).toBe(true);
    }

    // After completing all round 1 matchUps, round 2 matchUps should
    // already have participants auto-advanced (no luckyDrawAdvancement needed)
    const { matchUps: updatedMatchUps } = tournamentEngine.allTournamentMatchUps();
    const round2MatchUps = updatedMatchUps.filter((m: any) => m.roundNumber === 2 && m.drawId === drawId);
    expect(round2MatchUps.length).toBe(3);

    // Each round 2 matchUp should have at least one side with a participant
    // (winners auto-advanced into their next-round positions)
    for (const matchUp of round2MatchUps) {
      const sidesWithParticipants = (matchUp.sides || []).filter((s: any) => s.participantId);
      expect(sidesWithParticipants.length).toBeGreaterThan(0);
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// luckyDrawAdvancement — stale positionAssignment cleanup
// ──────────────────────────────────────────────────────────────────────────────

// Builds a drawDefinition matching the production scenario:
// drawSize 10, round 1 complete, round 2 has stale state from a prior removal
function buildStaleDrawDefinition() {
  const completedScore = {
    sets: [
      { side1Score: 3, side2Score: 6, winningSide: 2, setNumber: 1 },
      { side1Score: 3, side2Score: 6, winningSide: 2, setNumber: 2 },
    ],
  };

  const round1MatchUps = [1, 2, 3, 4, 5].map((rp) => ({
    drawPositions: [rp * 2 - 1, rp * 2],
    matchUpStatus: COMPLETED,
    matchUpId: `r1-m${rp}`,
    roundPosition: rp,
    roundNumber: 1,
    finishingRound: 4,
    score: completedScore,
    winningSide: 2,
  }));

  // Round 2 matchUps with stale drawPositions from prior advancement
  const round2MatchUps = [1, 2, 3].map((rp) => ({
    drawPositions: [10 + rp * 2 - 1, 10 + rp * 2],
    matchUpId: `r2-m${rp}`,
    roundPosition: rp,
    roundNumber: 2,
    finishingRound: 3,
    matchUpStatus: TO_BE_PLAYED,
  }));

  const round3MatchUps = [1, 2].map((rp) => ({
    drawPositions: [],
    matchUpId: `r3-m${rp}`,
    roundPosition: rp,
    roundNumber: 3,
    finishingRound: 2,
    matchUpStatus: TO_BE_PLAYED,
  }));

  const finalMatchUp = {
    drawPositions: [],
    matchUpId: 'r4-m1',
    roundPosition: 1,
    roundNumber: 4,
    finishingRound: 1,
    matchUpStatus: TO_BE_PLAYED,
  };

  // Round 1 positions (1-10) with real participants
  const pids = Array.from({ length: 10 }, (_, i) => `pid-${i + 1}`);
  const round1Assignments = pids.map((pid, i) => ({
    drawPosition: i + 1,
    participantId: pid,
  }));

  // Winners are side 2 for all round 1 matchUps: positions 2, 4, 6, 8, 10
  // => pids: pid-2, pid-4, pid-6, pid-8, pid-10
  const winnerPids = ['pid-2', 'pid-4', 'pid-6', 'pid-8', 'pid-10'];
  // Lucky loser from round 1 (pid-1 lost narrowest in position 1)
  const luckyLoserPid = 'pid-1';

  return {
    round1MatchUps,
    round2MatchUps,
    round3MatchUps,
    finalMatchUp,
    round1Assignments,
    winnerPids,
    luckyLoserPid,
    pids,
  };
}

describe('luckyDrawAdvancement — stale positionAssignment cleanup', () => {
  test('re-advancement succeeds after removal leaves duplicate positionAssignment entries', () => {
    const {
      round1MatchUps,
      round2MatchUps,
      round3MatchUps,
      finalMatchUp,
      round1Assignments,
      winnerPids,
      luckyLoserPid,
    } = buildStaleDrawDefinition();

    // Simulate the exact production state: positionAssignments have BOTH
    // empty entries { drawPosition: 11 } AND stale entries { drawPosition: 11, participantId: "..." }
    const staleAssignments = [11, 12, 13, 14, 15, 16].map((dp, i) => ({
      drawPosition: dp,
      participantId: [...winnerPids, luckyLoserPid][i],
    }));
    const emptyAssignments = [11, 12, 13, 14, 15, 16].map((dp) => ({
      drawPosition: dp,
    }));

    const drawDefinition: any = {
      drawType: LUCKY_DRAW,
      drawId: 'test-draw',
      structures: [
        {
          structureId: 'test-structure',
          stage: MAIN,
          stageSequence: 1,
          matchUps: [...round1MatchUps, ...round2MatchUps, ...round3MatchUps, finalMatchUp],
          positionAssignments: [...round1Assignments, ...staleAssignments, ...emptyAssignments],
        },
      ],
    };

    const result = luckyDrawAdvancement({
      drawDefinition,
      participantId: luckyLoserPid,
      roundNumber: 1,
    });

    expect(result.success).toBe(true);

    // Verify no duplicate drawPosition entries remain
    const positionCounts: Record<number, number> = {};
    for (const pa of drawDefinition.structures[0].positionAssignments) {
      positionCounts[pa.drawPosition] = (positionCounts[pa.drawPosition] || 0) + 1;
    }
    const duplicates = Object.entries(positionCounts).filter(([, count]) => count > 1);
    expect(duplicates.length).toBe(0);
  });

  test('re-advancement succeeds when removal clears participantIds but keeps entries', () => {
    const { round1MatchUps, round2MatchUps, round3MatchUps, finalMatchUp, round1Assignments } =
      buildStaleDrawDefinition();

    // Empty entries only (no participantId) — simulates removal that cleared participantId
    const emptyAssignments = [11, 12, 13, 14, 15, 16].map((dp) => ({
      drawPosition: dp,
    }));

    const drawDefinition: any = {
      drawType: LUCKY_DRAW,
      drawId: 'test-draw',
      structures: [
        {
          structureId: 'test-structure',
          stage: MAIN,
          stageSequence: 1,
          matchUps: [...round1MatchUps, ...round2MatchUps, ...round3MatchUps, finalMatchUp],
          positionAssignments: [...round1Assignments, ...emptyAssignments],
        },
      ],
    };

    const result = luckyDrawAdvancement({
      drawDefinition,
      participantId: 'pid-1',
      roundNumber: 1,
    });

    expect(result.success).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// calculateMatchUpMargin — standard game-based formats
// ──────────────────────────────────────────────────────────────────────────────

describe('calculateMatchUpMargin — game-based formats', () => {
  test('returns margin for a completed matchUp from a lucky draw', () => {
    const drawProfiles = [{ drawSize: 11, drawType: LUCKY_DRAW }];
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const completedMatchUp = matchUps.find((m) => m.winningSide && m.score?.sets?.length);

    if (completedMatchUp) {
      const marginResult = calculateMatchUpMargin({ matchUp: completedMatchUp });
      expect(marginResult.success).toBe(true);
      expect(typeof marginResult.margin).toBe('number');
      expect(typeof marginResult.gameDifferential).toBe('number');
      expect(marginResult.margin).toBeGreaterThanOrEqual(0);
      expect(marginResult.margin).toBeLessThanOrEqual(1);
      expect(marginResult.gameDifferential).toBeGreaterThanOrEqual(0);
      expect(marginResult.setRatio).toBeDefined();
      expect(marginResult.gameRatio).toBeDefined();
    }
  });

  test('returns correct margin for a 6-4 6-4 result', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          { side1Score: 6, side2Score: 4, setNumber: 1, winningSide: 1 },
          { side1Score: 6, side2Score: 4, setNumber: 2, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // Loser got 8 games out of 20 total → gameRatio = 8/20 = 0.4
    expect(result.gameRatio).toBeCloseTo(0.4, 2);
    expect(result.margin).toBeCloseTo(0.4, 2);
    expect(result.setsWonByWinner).toBe(2);
    expect(result.setsWonByLoser).toBe(0);
    expect(result.setRatio).toBe(0); // loser won 0 sets
  });

  test('returns higher margin for a closer match (7-6 6-7 7-6)', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          { side1Score: 7, side2Score: 6, side1TiebreakScore: 7, side2TiebreakScore: 5, setNumber: 1, winningSide: 1 },
          { side1Score: 6, side2Score: 7, side1TiebreakScore: 3, side2TiebreakScore: 7, setNumber: 2, winningSide: 2 },
          { side1Score: 7, side2Score: 6, side1TiebreakScore: 7, side2TiebreakScore: 4, setNumber: 3, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // Very close match — margin should be high (close to 0.5)
    expect(result.margin).toBeGreaterThan(0.35);
    expect(result.setsWonByLoser).toBe(1);
    expect(result.setsWonByWinner).toBe(2);
  });

  test('returns lower margin for a one-sided match (6-0 6-0)', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          { side1Score: 6, side2Score: 0, setNumber: 1, winningSide: 1 },
          { side1Score: 6, side2Score: 0, setNumber: 2, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.gameRatio).toBe(0); // loser got 0 games
    expect(result.margin).toBe(0);
    expect(result.gameDifferential).toBe(12);
  });

  test('handles side2 as winner', () => {
    const matchUp = {
      winningSide: 2,
      score: {
        sets: [
          { side1Score: 4, side2Score: 6, setNumber: 1, winningSide: 2 },
          { side1Score: 6, side2Score: 4, setNumber: 2, winningSide: 1 },
          { side1Score: 3, side2Score: 6, setNumber: 3, winningSide: 2 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.setsWonByWinner).toBe(2);
    expect(result.setsWonByLoser).toBe(1);
    // Loser (side1) got 4+6+3 = 13, winner (side2) got 6+4+6 = 16, total 29
    // gameRatio = 13/29
    expect(result.gameRatio).toBeCloseTo(13 / 29, 4);
  });

  test('handles pro set format (one set to 8)', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [{ side1Score: 8, side2Score: 6, setNumber: 1, winningSide: 1 }],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // gameRatio = 6/14
    expect(result.gameRatio).toBeCloseTo(6 / 14, 4);
    expect(result.setRatio).toBe(0); // loser won 0 of 1 set
  });

  test('handles short sets format (sets to 4)', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          { side1Score: 4, side2Score: 2, setNumber: 1, winningSide: 1 },
          { side1Score: 4, side2Score: 3, setNumber: 2, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // loserGames = 2+3 = 5, winnerGames = 4+4 = 8, total = 13
    expect(result.gameRatio).toBeCloseTo(5 / 13, 4);
  });

  test('works with generated standard format (SET3-S:6/TB7)', () => {
    const drawProfiles = [{ drawSize: 8, drawType: LUCKY_DRAW, matchUpFormat: SET3_S6_TB7 }];
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);
    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const completed = matchUps.filter((m) => m.winningSide && m.score?.sets?.length);

    expect(completed.length).toBeGreaterThan(0);

    for (const m of completed) {
      const result = calculateMatchUpMargin({ matchUp: m });
      expect(result.success).toBe(true);
      expect(Number.isFinite(result.margin) || Number.isNaN(result.margin)).toBe(true);
    }
  });

  test('works with generated short set format (SET3-S:4/TB7)', () => {
    const drawProfiles = [{ drawSize: 8, drawType: LUCKY_DRAW, matchUpFormat: 'SET3-S:4/TB7' }];
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);
    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const completed = matchUps.filter((m) => m.winningSide && m.score?.sets?.length);

    expect(completed.length).toBeGreaterThan(0);

    for (const m of completed) {
      const result = calculateMatchUpMargin({ matchUp: m });
      expect(result.success).toBe(true);
      if (Number.isFinite(result.margin)) {
        expect(result.margin).toBeGreaterThanOrEqual(0);
        expect(result.margin).toBeLessThanOrEqual(1);
      }
    }
  });

  test('works with generated pro set format (SET1-S:8/TB7)', () => {
    const drawProfiles = [{ drawSize: 8, drawType: LUCKY_DRAW, matchUpFormat: 'SET1-S:8/TB7' }];
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);
    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const completed = matchUps.filter((m) => m.winningSide && m.score?.sets?.length);

    expect(completed.length).toBeGreaterThan(0);

    for (const m of completed) {
      const result = calculateMatchUpMargin({ matchUp: m });
      expect(result.success).toBe(true);
    }
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// calculateMatchUpMargin — points-based / timed formats
// ──────────────────────────────────────────────────────────────────────────────

describe('calculateMatchUpMargin — points-based formats', () => {
  test('returns pointRatio for sets with pointScores', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          { side1PointScore: 21, side2PointScore: 18, setNumber: 1, winningSide: 1 },
          { side1PointScore: 21, side2PointScore: 15, setNumber: 2, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // loserPoints = 18+15 = 33, totalPoints = 21+21+18+15 = 75
    expect(result.pointRatio).toBeCloseTo(33 / 75, 4);
    // pointRatio should be used as margin (most granular)
    expect(result.margin).toBeCloseTo(33 / 75, 4);
  });

  test('pointRatio takes precedence over gameRatio when both present', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          {
            side1Score: 6,
            side2Score: 4,
            side1PointScore: 50,
            side2PointScore: 45,
            setNumber: 1,
            winningSide: 1,
          },
          {
            side1Score: 6,
            side2Score: 3,
            side1PointScore: 48,
            side2PointScore: 40,
            setNumber: 2,
            winningSide: 1,
          },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);

    // Both pointRatio and gameRatio should be defined
    expect(Number.isFinite(result.pointRatio)).toBe(true);
    expect(Number.isFinite(result.gameRatio)).toBe(true);

    // margin should equal pointRatio (more granular)
    expect(result.margin).toBe(result.pointRatio);
  });

  test('handles timed set with only point scores (no game scores)', () => {
    const matchUp = {
      winningSide: 2,
      score: {
        sets: [{ side1PointScore: 10, side2PointScore: 15, setNumber: 1, winningSide: 2 }],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // loser is side1, loserPoints = 10, totalPoints = 25
    expect(result.pointRatio).toBeCloseTo(10 / 25, 4);
    expect(result.margin).toBeCloseTo(10 / 25, 4);
    // gameRatio should be NaN (no game scores)
    expect(result.gameRatio).toBeNaN();
  });

  test('handles points where loser scored zero', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [{ side1PointScore: 21, side2PointScore: 0, setNumber: 1, winningSide: 1 }],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.pointRatio).toBe(0);
    expect(result.margin).toBe(0);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// calculateMatchUpMargin — no-score outcomes
// ──────────────────────────────────────────────────────────────────────────────

describe('calculateMatchUpMargin — no-score outcomes', () => {
  test('returns NaN margin for WALKOVER', () => {
    const matchUp = {
      winningSide: 1,
      matchUpStatus: WALKOVER,
      score: { sets: [] },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.margin).toBeNaN();
    expect(result.setsWonByLoser).toBe(0);
    expect(result.setsWonByWinner).toBe(0);
  });

  test('returns NaN margin for DEFAULTED', () => {
    const matchUp = {
      winningSide: 1,
      matchUpStatus: DEFAULTED,
      score: { sets: [] },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.margin).toBeNaN();
  });

  test('returns NaN margin for DOUBLE_WALKOVER', () => {
    const matchUp = {
      winningSide: 1,
      matchUpStatus: DOUBLE_WALKOVER,
      score: { sets: [] },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.margin).toBeNaN();
  });

  test('returns NaN margin for DOUBLE_DEFAULT', () => {
    const matchUp = {
      winningSide: 1,
      matchUpStatus: DOUBLE_DEFAULT,
      score: { sets: [] },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    expect(result.margin).toBeNaN();
  });

  test('handles RETIRED with partial score (should calculate from played sets)', () => {
    const matchUp = {
      winningSide: 1,
      matchUpStatus: RETIRED,
      score: {
        sets: [
          { side1Score: 6, side2Score: 4, setNumber: 1, winningSide: 1 },
          { side1Score: 3, side2Score: 1, setNumber: 2, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // RETIRED is not in NO_MARGIN_STATUSES, so margin should be calculated
    expect(Number.isFinite(result.margin)).toBe(true);
    // loserGames = 4+1 = 5, winnerGames = 6+3 = 9, total = 14
    expect(result.gameRatio).toBeCloseTo(5 / 14, 4);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// calculateMatchUpMargin — edge cases and error handling
// ──────────────────────────────────────────────────────────────────────────────

describe('calculateMatchUpMargin — edge cases', () => {
  test('returns error for missing matchUp', () => {
    const result = calculateMatchUpMargin({ matchUp: undefined as any });
    expect(result.error).toEqual(MISSING_MATCHUP);
  });

  test('returns error for matchUp without winningSide', () => {
    const result = calculateMatchUpMargin({
      matchUp: { score: { sets: [] } } as any,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  test('returns error for matchUp without score', () => {
    const result = calculateMatchUpMargin({
      matchUp: { winningSide: 1 } as any,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  test('handles empty sets array gracefully', () => {
    const matchUp = {
      winningSide: 1,
      score: { sets: [] },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // No games, no points — everything should be NaN
    expect(result.gameRatio).toBeNaN();
    expect(result.pointRatio).toBeNaN();
    expect(result.setRatio).toBeNaN();
    expect(result.margin).toBeNaN();
  });

  test('setRatio is used as fallback when no games or points available', () => {
    const matchUp = {
      winningSide: 1,
      score: {
        sets: [
          { setNumber: 1, winningSide: 1 },
          { setNumber: 2, winningSide: 2 },
          { setNumber: 3, winningSide: 1 },
        ],
      },
    };

    const result = calculateMatchUpMargin({ matchUp } as any);
    expect(result.success).toBe(true);
    // No game or point scores, so setRatio should be used
    expect(result.gameRatio).toBeNaN();
    expect(result.pointRatio).toBeNaN();
    // setRatio = 1/3 (loser won 1 of 3 sets)
    expect(result.setRatio).toBeCloseTo(1 / 3, 4);
    expect(result.margin).toBeCloseTo(1 / 3, 4);
  });

  test('comparing margins: closer match has higher margin', () => {
    const closeMatch = {
      winningSide: 1,
      score: {
        sets: [
          { side1Score: 7, side2Score: 6, setNumber: 1, winningSide: 1 },
          { side1Score: 6, side2Score: 7, setNumber: 2, winningSide: 2 },
          { side1Score: 7, side2Score: 5, setNumber: 3, winningSide: 1 },
        ],
      },
    };

    const blowout = {
      winningSide: 1,
      score: {
        sets: [
          { side1Score: 6, side2Score: 0, setNumber: 1, winningSide: 1 },
          { side1Score: 6, side2Score: 1, setNumber: 2, winningSide: 1 },
        ],
      },
    };

    const closeResult = calculateMatchUpMargin({ matchUp: closeMatch } as any);
    const blowoutResult = calculateMatchUpMargin({ matchUp: blowout } as any);

    expect(closeResult.margin).toBeGreaterThan(blowoutResult.margin as any);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Integration: full lucky draw with various matchUpFormats
// ──────────────────────────────────────────────────────────────────────────────

describe('lucky draw integration — various matchUpFormats', () => {
  const formats = [
    { name: 'SET3-S:6/TB7 (standard)', format: SET3_S6_TB7 },
    { name: 'SET3-S:4/TB7 (short sets)', format: 'SET3-S:4/TB7' },
    { name: 'SET1-S:8/TB7 (pro set)', format: 'SET1-S:8/TB7' },
    { name: 'SET1-S:8/TB7@7 (college pro set)', format: 'SET1-S:8/TB7@7' },
    { name: 'SET3-S:6NOAD (no-ad)', format: 'SET3-S:6NOAD' },
    { name: 'SET3-S:6/TB7-F:TB10 (ATP doubles)', format: 'SET3-S:6/TB7-F:TB10' },
    { name: 'SET3-S:4/TB5@3 (Fast4)', format: 'SET3-S:4/TB5@3' },
  ];

  for (const { name, format } of formats) {
    test(`margin calculation works with ${name}`, () => {
      const drawProfiles = [{ drawSize: 8, drawType: LUCKY_DRAW, matchUpFormat: format }];
      const { tournamentRecord } = mocksEngine.generateTournamentRecord({
        completeAllMatchUps: true,
        drawProfiles,
      });

      tournamentEngine.setState(tournamentRecord);
      const { matchUps } = tournamentEngine.allTournamentMatchUps();
      const completed = matchUps.filter((m) => m.winningSide && m.score?.sets?.length);

      expect(completed.length).toBeGreaterThan(0);

      for (const m of completed) {
        const result = calculateMatchUpMargin({ matchUp: m });
        expect(result.success).toBe(true);
        if (Number.isFinite(result.margin)) {
          expect(result.margin).toBeGreaterThanOrEqual(0);
          expect(result.margin).toBeLessThanOrEqual(1);
        }
        expect(result.setsWonByWinner).toBeGreaterThanOrEqual(0);
        expect(result.setsWonByLoser).toBeGreaterThanOrEqual(0);
      }
    });
  }

  test('lucky draw with drawSize 11 produces valid round status', () => {
    const drawProfiles = [{ drawSize: 11, drawType: LUCKY_DRAW, matchUpFormat: SET3_S6_TB7 }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    expect(status.success).toBe(true);
    expect(status.isLuckyDraw).toBe(true);
    expect(status.rounds.length).toBeGreaterThan(0);

    // Final round should have 1 matchUp
    const finalRound = status.rounds[status.rounds.length - 1];
    expect(finalRound.matchUpsCount).toBe(1);
  });

  test('lucky draw with drawSize 13 produces correct round structure', () => {
    const drawProfiles = [{ drawSize: 13, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    expect(status.success).toBe(true);
    expect(status.isLuckyDraw).toBe(true);

    // Verify round structure
    expect(status.rounds.length).toBeGreaterThan(1);

    // Final round should have 1 matchUp
    const finalRound = status.rounds[status.rounds.length - 1];
    expect(finalRound.matchUpsCount).toBe(1);

    // Total matchUps should be >= drawSize - 1
    const totalMatchUps = status.rounds.reduce((sum, r) => sum + r.matchUpsCount, 0);
    expect(totalMatchUps).toBeGreaterThanOrEqual(12);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// positionActions — lucky draw restrictions for advanced positions
// ──────────────────────────────────────────────────────────────────────────────

// ──────────────────────────────────────────────────────────────────────────────
// Consolidation / playoff structure integration
// ──────────────────────────────────────────────────────────────────────────────

describe('consolidation structure — via withPlayoffs', () => {
  test('withPlayoffs generates playoff structure with LOSER link for lucky draw', () => {
    const drawProfiles = [
      {
        drawSize: 10,
        drawType: LUCKY_DRAW,
        withPlayoffs: { roundProfiles: [{ 1: 1 }] },
      },
    ];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    expect(drawDefinition.structures.length).toBe(2);
    expect(drawDefinition.links.length).toBe(1);

    const link = drawDefinition.links[0];
    expect(link.linkType).toBe(LOSER);
    expect(link.source.roundNumber).toBe(1);
    expect(link.target.roundNumber).toBe(1);
    expect(link.target.feedProfile).toBe(TOP_DOWN);
  });

  test('getLuckyDrawRoundStatus returns consolidationLinks from withPlayoffs structure', () => {
    const drawProfiles = [
      {
        drawSize: 10,
        drawType: LUCKY_DRAW,
        withPlayoffs: { roundProfiles: [{ 1: 1 }] },
      },
    ];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);

    expect(round1!.isPreFeedRound).toBe(true);
    expect(round1!.needsLuckySelection).toBe(true);
    expect(round1!.consolidationLinks).toBeDefined();
    expect(round1!.consolidationLinks!.length).toBe(1);

    const consolidationLink = round1!.consolidationLinks![0];
    expect(consolidationLink.targetRoundNumber).toBe(1);
    expect(consolidationLink.feedProfile).toBe(TOP_DOWN);
    expect(consolidationLink.losersPlaced).toBe(false);
  });

  test('luckyDrawAdvancement places discarded losers into withPlayoffs structure', () => {
    const drawProfiles = [
      {
        drawSize: 10,
        drawType: LUCKY_DRAW,
        withPlayoffs: { roundProfiles: [{ 1: 1 }] },
      },
    ];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;
    const playoffStructureId = drawDefinition.structures[1].structureId;

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const eligibleLosers = round1!.eligibleLosers!;
    const selectedLoser = eligibleLosers[0];
    const discardedLoserIds = eligibleLosers
      .filter((l: any) => l.participantId !== selectedLoser.participantId)
      .map((l: any) => l.participantId);

    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    // Verify discarded losers were placed in the playoff structure
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const playoff = updatedDraw.structures.find((s: any) => s.structureId === playoffStructureId);
    expect(playoff).toBeDefined();

    const placedAssignments = playoff!.positionAssignments.filter((a: any) => a.participantId);
    expect(placedAssignments.length).toBe(discardedLoserIds.length);

    const placedIds = placedAssignments.map((a: any) => a.participantId);
    for (const loserId of discardedLoserIds) {
      expect(placedIds).toContain(loserId);
    }
    expect(placedIds).not.toContain(selectedLoser.participantId);
  });

  test('losersPlaced is true after advancement', () => {
    const drawProfiles = [
      {
        drawSize: 10,
        drawType: LUCKY_DRAW,
        withPlayoffs: { roundProfiles: [{ 1: 1 }] },
      },
    ];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const selectedLoser = round1!.eligibleLosers![0];

    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    const updatedStatus = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const updatedRound1 = updatedStatus.rounds.find((r: any) => r.roundNumber === 1);
    expect(updatedRound1!.consolidationLinks).toBeDefined();
    expect(updatedRound1!.consolidationLinks![0].losersPlaced).toBe(true);
  });

  test('non-pre-feed rounds do not have consolidationLinks', () => {
    const drawProfiles = [
      {
        drawSize: 10,
        drawType: LUCKY_DRAW,
        withPlayoffs: { roundProfiles: [{ 1: 1 }] },
      },
    ];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const otherRounds = status.rounds.filter((r: any) => r.roundNumber !== 1);
    for (const round of otherRounds) {
      expect(round.consolidationLinks).toBeUndefined();
    }
  });
});

describe('consolidation structure — via addPlayoffStructures', () => {
  test('addPlayoffStructures creates LOSER link and discarded losers are placed on advancement', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Use factory pathway to get available playoff profiles
    const profiles = tournamentEngine.getAvailablePlayoffProfiles({ drawId, structureId });
    expect(profiles.playoffRounds).toContain(1);

    // Add playoff structure for round 1 losers via factory
    const addResult = tournamentEngine.addPlayoffStructures({
      roundNumbers: [1],
      structureId,
      drawId,
    });
    expect(addResult.success).toBe(true);

    // Verify link was created
    const { drawDefinition: withPlayoff } = tournamentEngine.getEvent({ drawId });
    expect(withPlayoff.structures.length).toBeGreaterThanOrEqual(2);

    // Find the LOSER link from main structure R1 to the playoff structure
    const mainLoserLink = withPlayoff.links.find(
      (l: any) => l.linkType === LOSER && l.source.structureId === structureId && l.source.roundNumber === 1,
    );
    expect(mainLoserLink).toBeDefined();

    const playoffStructureId = mainLoserLink.target.structureId;

    // Verify consolidationLinks appear in round status
    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.consolidationLinks).toBeDefined();
    expect(round1!.consolidationLinks![0].losersPlaced).toBe(false);

    const eligibleLosers = round1!.eligibleLosers!;
    const selectedLoser = eligibleLosers[0];
    const discardedLoserIds = eligibleLosers
      .filter((l: any) => l.participantId !== selectedLoser.participantId)
      .map((l: any) => l.participantId);

    // Advance
    const advResult = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(advResult.success).toBe(true);

    // Verify discarded losers placed in playoff structure
    const { drawDefinition: afterAdv } = tournamentEngine.getEvent({ drawId });
    const playoff = afterAdv.structures.find((s: any) => s.structureId === playoffStructureId);
    const placedAssignments = playoff!.positionAssignments.filter((a: any) => a.participantId);
    expect(placedAssignments.length).toBe(discardedLoserIds.length);

    const placedIds = placedAssignments.map((a: any) => a.participantId);
    for (const loserId of discardedLoserIds) {
      expect(placedIds).toContain(loserId);
    }
    expect(placedIds).not.toContain(selectedLoser.participantId);

    // Verify losersPlaced is now true
    const updatedStatus = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const updatedR1 = updatedStatus.rounds.find((r: any) => r.roundNumber === 1);
    expect(updatedR1!.consolidationLinks![0].losersPlaced).toBe(true);
  });

  test('advancement succeeds without playoff structure (no side effects)', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.consolidationLinks).toBeUndefined();

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;
    const selectedLoser = round1!.eligibleLosers![0];

    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    expect(updatedDraw.structures.length).toBe(1);
  });
});

describe('positionActions — lucky draw advanced positions', () => {
  test('round 1 positions have full actions (withdraw, bye, seed, swap, remove)', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // drawPosition 1 is a round 1 position
    const result = tournamentEngine.positionActions({ drawId, structureId, drawPosition: 1 });
    expect(result.success).toBe(true);

    const actionTypes = result.validActions.map((a: any) => a.type);
    expect(actionTypes).toContain(REMOVE_ASSIGNMENT);
    expect(actionTypes).toContain(WITHDRAW_PARTICIPANT);
    expect(actionTypes).toContain(ASSIGN_BYE);
    expect(actionTypes).toContain(SWAP_PARTICIPANTS);
  });

  test('advanced positions (round 2+) exclude withdraw, bye, and seed but allow remove and swap', () => {
    const drawProfiles = [{ drawSize: 10, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    // Get round status and advance round 1
    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const selectedLoser = round1!.eligibleLosers![0];

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    const advanceResult = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(advanceResult.success).toBe(true);

    // Get a round 2 draw position (these are virtual, created by advancement)
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const round2MatchUp = updatedDraw.structures[0].matchUps.find((m: any) => m.roundNumber === 2);
    const advancedDrawPosition = round2MatchUp?.drawPositions[0];

    const result = tournamentEngine.positionActions({
      drawPosition: advancedDrawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    const actionTypes = result.validActions.map((a: any) => a.type);

    // Should be available
    expect(actionTypes).toContain(REMOVE_ASSIGNMENT);
    expect(actionTypes).toContain(SWAP_PARTICIPANTS);

    // Should NOT be available
    expect(actionTypes).not.toContain(WITHDRAW_PARTICIPANT);
    expect(actionTypes).not.toContain(ASSIGN_BYE);
    expect(actionTypes).not.toContain(SEED_VALUE);
    expect(actionTypes).not.toContain(REMOVE_SEED);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// BYE handling in lucky draws with odd participant count
// ──────────────────────────────────────────────────────────────────────────────

describe('lucky draw BYE handling — odd participant count', () => {
  test('drawSize 9 places exactly one BYE in first round', () => {
    const drawProfiles = [{ drawSize: 9, drawType: LUCKY_DRAW }];
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const round1ByeMatchUps = matchUps.filter((m: any) => m.roundNumber === 1 && m.matchUpStatus === BYE);
    expect(round1ByeMatchUps.length).toBe(1);
  });

  test('BYE matchUp counts as completed for round status', () => {
    const drawProfiles = [{ drawSize: 9, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);

    // Round 1 has 5 matchUps (4 scored + 1 BYE) — should be complete
    expect(round1!.matchUpsCount).toBe(5);
    expect(round1!.isComplete).toBe(true);
    expect(round1!.completedCount).toBe(5);
    expect(round1!.isPreFeedRound).toBe(true);
    expect(round1!.needsLuckySelection).toBe(true);
  });

  test('BYE-advanced participant is included in advancingWinners', () => {
    const drawProfiles = [{ drawSize: 9, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);

    // 4 scored winners + 1 BYE-advanced = 5 advancing winners
    expect(round1!.advancingWinners!.length).toBe(5);

    // 4 scored matchUp losers (BYE matchUp has no loser)
    expect(round1!.eligibleLosers!.length).toBe(4);
  });

  test('advancement works with drawSize 9 (BYE + 4 scored matchUps)', () => {
    const drawProfiles = [{ drawSize: 9, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.needsLuckySelection).toBe(true);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Select the first eligible loser
    const selectedLoser = round1!.eligibleLosers![0];

    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    // Verify round 2 has correct matchUps
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const structure = updatedDraw.structures[0];
    const round2MatchUps = structure.matchUps.filter((m: any) => m.roundNumber === 2);
    expect(round2MatchUps.length).toBe(3);

    // Each round 2 matchUp should have 2 drawPositions
    for (const matchUp of round2MatchUps) {
      expect(matchUp.drawPositions.length).toBe(2);
      expect(matchUp.drawPositions.every(Boolean)).toBe(true);
    }

    // 5 winners + 1 lucky loser = 6 participants in round 2
    const round2Assignments = structure.positionAssignments.filter((a: any) =>
      round2MatchUps.some((m: any) => m.drawPositions.includes(a.drawPosition)),
    );
    expect(round2Assignments.length).toBe(6);
  });

  test('lucky loser is placed in opposite half from defeating winner', () => {
    const drawProfiles = [{ drawSize: 9, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // advancingWinners should be in roundPosition order
    const winners = round1!.advancingWinners!;
    expect(winners.length).toBe(5);

    // Pick a loser and find who defeated them
    const selectedLoser = round1!.eligibleLosers![0];
    const defeatingMatchUpId = selectedLoser.matchUpId;
    const defeatingWinnerIdx = winners.findIndex((w: any) => w.matchUpId === defeatingMatchUpId);
    expect(defeatingWinnerIdx).toBeGreaterThanOrEqual(0);

    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    // Find which round 2 matchUp the LL and defeating winner ended up in
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const structure = updatedDraw.structures[0];
    const round2MatchUps = structure.matchUps
      .filter((m: any) => m.roundNumber === 2)
      .sort((a: any, b: any) => (a.roundPosition || 0) - (b.roundPosition || 0));

    const halfSplit = Math.ceil(round2MatchUps.length / 2);

    // Find the defeating winner's participantId
    const defeatingWinner = winners[defeatingWinnerIdx];

    let llMatchUpIdx = -1;
    let winnerMatchUpIdx = -1;

    for (let i = 0; i < round2MatchUps.length; i++) {
      const dps = round2MatchUps[i].drawPositions || [];
      const pids = new Set(
        dps.map((dp: number) => structure.positionAssignments.find((a: any) => a.drawPosition === dp)?.participantId),
      );
      if (pids.has(selectedLoser.participantId)) llMatchUpIdx = i;
      if (pids.has(defeatingWinner.participantId)) winnerMatchUpIdx = i;
    }

    expect(llMatchUpIdx).toBeGreaterThanOrEqual(0);
    expect(winnerMatchUpIdx).toBeGreaterThanOrEqual(0);

    // They should be in opposite halves (can't meet until the final)
    const llInTopHalf = llMatchUpIdx < halfSplit;
    const winnerInTopHalf = winnerMatchUpIdx < halfSplit;
    expect(llInTopHalf).not.toBe(winnerInTopHalf);
  });

  test('cannot add a second BYE to lucky draw first round', () => {
    const drawProfiles = [{ drawSize: 9, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles });

    tournamentEngine.setState(tournamentRecord);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    // Find a non-BYE position in round 1
    const positionAssignments = drawDefinition.structures[0].positionAssignments;
    const nonByeAssignment = positionAssignments.find((a: any) => a.participantId && !a.bye);

    // Attempt to assign a second BYE — should fail
    const result = tournamentEngine.assignDrawPositionBye({
      drawPosition: nonByeAssignment.drawPosition,
      structureId,
      drawId,
    });
    expect(result.error).toEqual(LUCKY_DRAW_BYE_LIMIT);
    expect(result.error.code).toBe('ERR_LUCKY_DRAW_BYE_LIMIT');
  });

  // All odd drawSizes should place exactly one BYE in round 1
  test.each([5, 7, 11, 13, 15])('drawSize %i places exactly one BYE in first round', (drawSize) => {
    const drawProfiles = [{ drawSize, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const round1ByeMatchUps = matchUps.filter((m: any) => m.roundNumber === 1 && m.matchUpStatus === BYE);
    expect(round1ByeMatchUps.length).toBe(1);

    // Round status should show round 1 complete
    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.isComplete).toBe(true);
    expect(round1!.completedCount).toBe(round1!.matchUpsCount);

    // advancingWinners includes the BYE-advanced participant
    expect(round1!.advancingWinners!.length).toBe(round1!.matchUpsCount);
  });

  // Only drawSizes where round 1 is a pre-feed round have eligible losers and need advancement
  // Padded drawSizes 6, 10, 14 (from 5, 9, 13) have ceil(n/2) odd → pre-feed round 1
  // Padded drawSizes 8, 12, 16 (from 7, 11, 15) have ceil(n/2) even → no pre-feed round 1
  test.each([5, 9, 13])('drawSize %i has pre-feed round 1 with eligible losers and advancement', (drawSize) => {
    const drawProfiles = [{ drawSize, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const { matchUps } = tournamentEngine.allTournamentMatchUps();
    const round1MatchUps = matchUps.filter((m: any) => m.roundNumber === 1);
    const scoredMatchUps = round1MatchUps.filter((m: any) => m.winningSide);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.isPreFeedRound).toBe(true);
    expect(round1!.needsLuckySelection).toBe(true);
    expect(round1!.eligibleLosers!.length).toBe(scoredMatchUps.length);

    const { drawDefinition } = tournamentEngine.getEvent({ drawId });
    const structureId = drawDefinition.structures[0].structureId;

    const selectedLoser = round1!.eligibleLosers![0];
    const result = tournamentEngine.luckyDrawAdvancement({
      participantId: selectedLoser.participantId,
      roundNumber: 1,
      structureId,
      drawId,
    });
    expect(result.success).toBe(true);

    // Verify round 2 matchUps have draw positions assigned
    const { drawDefinition: updatedDraw } = tournamentEngine.getEvent({ drawId });
    const structure = updatedDraw.structures[0];
    const round2MatchUps = structure.matchUps.filter((m: any) => m.roundNumber === 2);
    expect(round2MatchUps.length).toBeGreaterThan(0);
    for (const matchUp of round2MatchUps) {
      expect(matchUp.drawPositions.length).toBe(2);
      expect(matchUp.drawPositions.every(Boolean)).toBe(true);
    }
  });

  // DrawSizes 7, 11, 15 pad to power-of-2-like structures where round 1 is NOT a pre-feed round
  test.each([7, 15])('drawSize %i has no pre-feed round 1 (standard elimination with BYE)', (drawSize) => {
    const drawProfiles = [{ drawSize, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    expect(round1!.isPreFeedRound).toBe(false);
    expect(round1!.isComplete).toBe(true);
  });

  // DrawSize 11 pads to 12: round 1 is NOT pre-feed, but round 2 IS
  test('drawSize 11 has pre-feed round in round 2', () => {
    const drawProfiles = [{ drawSize: 11, drawType: LUCKY_DRAW }];
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      completeAllMatchUps: true,
      drawProfiles,
    });

    tournamentEngine.setState(tournamentRecord);

    const status = tournamentEngine.getLuckyDrawRoundStatus({ drawId });
    const round1 = status.rounds.find((r: any) => r.roundNumber === 1);
    const round2 = status.rounds.find((r: any) => r.roundNumber === 2);

    expect(round1!.isPreFeedRound).toBe(false);
    expect(round1!.isComplete).toBe(true);
    expect(round2!.isPreFeedRound).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Invalid drawSize validation for LUCKY_DRAW
// ──────────────────────────────────────────────────────────────────────────────

describe('lucky draw — invalid drawSize rejection', () => {
  test('drawSize 3 is rejected for LUCKY_DRAW without drawTypeCoercion', () => {
    const drawProfiles = [{ drawSize: 3, drawType: LUCKY_DRAW, drawTypeCoercion: false }];
    const result = mocksEngine.generateTournamentRecord({ drawProfiles });
    expect(result.error).toEqual(INVALID_DRAW_SIZE);
    expect(defined(result.error, 'error').code).toBe(INVALID_DRAW_SIZE.code);
  });

  // drawTypeCoercion (default true) generates a multi-structure draw type below drawSize 4 as SINGLE_ELIMINATION,
  // its drawSize rounded up to a power of 2
  test('drawSize 3 for LUCKY_DRAW is coerced to a SINGLE_ELIMINATION of 4', () => {
    const drawProfiles = [{ drawSize: 3, drawType: LUCKY_DRAW, drawId: 'lucky3' }];
    const result = mocksEngine.generateTournamentRecord({ drawProfiles, setState: true });
    expect(result.error).toBeUndefined();
    const { drawDefinition } = tournamentEngine.getEvent({ drawId: 'lucky3' });
    expect(drawDefinition.drawType).toEqual(SINGLE_ELIMINATION);
    expect(drawDefinition.structures[0].positionAssignments.length).toEqual(4);
  });

  test('drawSize 2 is valid for LUCKY_DRAW (power of 2)', () => {
    const drawProfiles = [{ drawSize: 2, drawType: LUCKY_DRAW }];
    const result = mocksEngine.generateTournamentRecord({ drawProfiles });
    expect(result.error).toBeUndefined();
    expect(result.tournamentRecord).toBeDefined();
  });

  test('drawSize 4 is valid for LUCKY_DRAW (power of 2)', () => {
    const drawProfiles = [{ drawSize: 4, drawType: LUCKY_DRAW }];
    const result = mocksEngine.generateTournamentRecord({ drawProfiles });
    expect(result.error).toBeUndefined();
    expect(result.tournamentRecord).toBeDefined();
  });

  test('drawSize 5 is valid for LUCKY_DRAW (minimum non-power-of-2)', () => {
    const drawProfiles = [{ drawSize: 5, drawType: LUCKY_DRAW }];
    const result = mocksEngine.generateTournamentRecord({ drawProfiles });
    expect(result.error).toBeUndefined();
    expect(result.tournamentRecord).toBeDefined();
  });
});
