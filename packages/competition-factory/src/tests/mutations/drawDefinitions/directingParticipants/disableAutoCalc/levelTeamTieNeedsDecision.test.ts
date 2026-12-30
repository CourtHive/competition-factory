import { resolveTieFormat, tieFormatConstants, tieFormats } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { COMPLETED, IN_PROGRESS, RETIRED } from '@Constants/matchUpStatusConstants';
import { INVALID_SCORE } from '@Constants/errorConditionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { TEAM_MATCHUP } from '@Constants/matchUpTypes';

const { INTENNSE_2026 } = tieFormatConstants;
const INTENNSE_2026_FORMAT = tieFormats.INTENNSE_2026;

/**
 * With automatic scoring a winner on a level TEAM tie records how it was decided, as a single
 * matchUp's does: `score.overtime` with `decidedIn: 'EXTERNAL'` and `decidedBy`. INTENNSE 2026 decides a tie by
 * `aggregateValue`; every segment is scored level, so the tie stands 140-140. Each case starts from a fresh record and
 * asserts the stored tie, not only the result.
 */
const decision = { decidedIn: 'EXTERNAL', decidedBy: { method: 'OFFICIAL_DECISION' } };

function playTie(drawType: string, { level }: { level: boolean }) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawType, eventType: TEAM_EVENT, tieFormat: resolveTieFormat(INTENNSE_2026) }],
    setState: true,
  });
  // a line with a winner needs its players: lineups attached for both teams
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  const tie = matchUps.find(
    (matchUp) =>
      matchUp.matchUpType === TEAM_MATCHUP && matchUp.roundNumber === 1 && matchUp.sides.every((s) => s.participantId),
  );
  const segments = matchUps.filter(({ matchUpTieId }) => matchUpTieId === tie.matchUpId);
  segments.forEach((segment, index) => {
    const twoSets = segment.matchUpFormat.startsWith('SET2');
    // not level: the first segment goes 21-20, so side 1 leads the aggregate by one
    const lead = !level && index === 0 ? 1 : 0;
    const sets = twoSets
      ? [
          { setNumber: 1, side1Score: 10 + lead, side2Score: 10 },
          { setNumber: 2, side1Score: 10, side2Score: 10 },
        ]
      : [{ setNumber: 1, side1Score: 20 + lead, side2Score: 20 }];
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, score: { sets }, ...(lead ? { winningSide: 1 } : {}) },
      matchUpId: segment.matchUpId,
      drawId: segment.drawId,
    });
    expect(result.success).toEqual(true);
  });
  return tie;
}

function readTie({ drawId, matchUpId }) {
  return tournamentEngine.findMatchUp({ drawId, matchUpId, inContext: true }).matchUp;
}

function expectUnchanged(tie, drawType: string) {
  const after = readTie(tie);
  expect(after.matchUpStatus).toEqual(drawType === ROUND_ROBIN ? COMPLETED : IN_PROGRESS);
  expect(after.winningSide).toBeUndefined();
  expect(after.score.scoreStringSide1).toEqual('140-140');
  expect(after.score.overtime).toBeUndefined();
}

describe.each([ROUND_ROBIN, SINGLE_ELIMINATION])('%s: a winner on a level TEAM tie', (drawType) => {
  it.each([true, false])('an unrecorded winner requires manual scoring (disableAutoCalc: %s)', (disableAutoCalc) => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, winningSide: 1 },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
      disableAutoCalc,
    });
    if (disableAutoCalc) {
      expect(result.success).toBe(true);
      expect(readTie(tie)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1, disableAutoCalc: true });
    } else {
      expect(result.error).toEqual(INVALID_SCORE);
      expectUnchanged(tie, drawType);
    }
  });

  it('refuses an unrecorded winner with no matchUpStatus', () => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { winningSide: 2 },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
    });
    expect(result.error).toEqual(INVALID_SCORE);
    expectUnchanged(tie, drawType);
  });

  it.each([true, false])(
    'accepts a recorded winner and keeps the aggregate (disableAutoCalc: %s)',
    (disableAutoCalc) => {
      const tie = playTie(drawType, { level: true });
      const result = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: COMPLETED, winningSide: 2, score: { overtime: decision } },
        matchUpId: tie.matchUpId,
        drawId: tie.drawId,
        disableAutoCalc,
      });
      expect(result.success).toEqual(true);
      const after = readTie(tie);
      expect(after.matchUpStatus).toEqual(COMPLETED);
      expect(after.winningSide).toEqual(2);
      expect(after.score.scoreStringSide1).toEqual('140-140');
      expect(after.score.overtime.decidedBy).toEqual(decision.decidedBy);
    },
  );

  // the scorecard's Override: a typed team score, always with its sets, under disableAutoCalc
  it('refuses a typed level team score with an unrecorded winner', () => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: {
        score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 2, winningSide: 1 }] },
        matchUpStatus: COMPLETED,
        winningSide: 1,
      },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
      disableAutoCalc: true,
    });
    expect(result.error).toEqual(INVALID_SCORE);
    expectUnchanged(tie, drawType);
  });

  it('accepts a typed level team score with its decision', () => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: {
        score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 2, winningSide: 1 }], overtime: decision },
        matchUpStatus: COMPLETED,
        winningSide: 1,
      },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
      disableAutoCalc: true,
    });
    expect(result.success).toEqual(true);
    const after = readTie(tie);
    expect(after.winningSide).toEqual(1);
    expect(after.score.sets[0]).toMatchObject({ side1Score: 2, side2Score: 2 });
    expect(after.score.overtime.decidedIn).toEqual('EXTERNAL');
  });

  it.each([
    { reason: 'no decidedBy', overtime: { decidedIn: 'EXTERNAL' } },
    { reason: 'an unknown method', overtime: { decidedIn: 'EXTERNAL', decidedBy: { method: 'COIN' } } },
  ])('refuses a record with $reason', ({ overtime }) => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, winningSide: 1, score: { overtime } },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
    });
    expect(result.error).toEqual(INVALID_SCORE);
    expectUnchanged(tie, drawType);
  });

  it('refuses a record without a winner', () => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, score: { overtime: decision } },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
    });
    expect(result.error).toEqual(INVALID_SCORE);
    expectUnchanged(tie, drawType);
  });

  it('keeps an exit naming its winner', () => {
    const tie = playTie(drawType, { level: true });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: RETIRED, winningSide: 1 },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
      disableAutoCalc: true,
    });
    expect(result.success).toEqual(true);
    expect(readTie(tie)).toMatchObject({ matchUpStatus: RETIRED, winningSide: 1 });
  });
});

describe.each([ROUND_ROBIN, SINGLE_ELIMINATION])('%s: a TEAM tie that is not level', (drawType) => {
  it('is decided by its lines', () => {
    const tie = playTie(drawType, { level: false });
    expect(readTie(tie)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(readTie(tie).score.scoreStringSide1).toEqual('141-140');
  });

  // a manual winner on a tie that is not level is unaffected: disableAutoCalc stays an override there
  it('takes a manual winner without a record', () => {
    const tie = playTie(drawType, { level: false });
    const result = tournamentEngine.setMatchUpStatus({
      outcome: {
        score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3, winningSide: 2 }] },
        matchUpStatus: COMPLETED,
        winningSide: 2,
      },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
      disableAutoCalc: true,
    });
    expect(result.success).toEqual(true);
    expect(readTie(tie)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  });

  it.each([true, false])('accepts a manual decision over uneven lines, with strings %s', (withStrings) => {
    const tie = playTie(drawType, { level: false });
    const sets = structuredClone(readTie(tie).score.sets);
    const strings = withStrings ? { scoreStringSide1: '140-140', scoreStringSide2: '140-140' } : {};
    const result = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: COMPLETED, winningSide: 1, score: { overtime: decision, ...strings } },
      matchUpId: tie.matchUpId,
      drawId: tie.drawId,
      disableAutoCalc: true,
    });
    expect(result.success).toEqual(true);
    const after = readTie(tie);
    expect(after.score.overtime).toEqual(decision);
    expect(after.winningSide).toBe(1);
    expect(after.score.sets).toStrictEqual(sets);
    expect(after.score.scoreStringSide1).toEqual(withStrings ? '140-140' : '141-140');
    expect(after.score.scoreStringSide2).toEqual(withStrings ? '140-140' : '140-141');
  });
});

// a tie format whose tally directives break a level total: its lines name the winner, and that winner needs no record
describe('a level total its tally directives decide', () => {
  // the points side 1 takes each line by, in the order the lines are played
  function directedTie(deltas = [1, 1, -2]) {
    const tieFormat: any = structuredClone(INTENNSE_2026_FORMAT);
    tieFormat.winCriteria = {
      ...tieFormat.winCriteria,
      tallyDirectives: [{ attribute: 'tieMatchUpsWon' }],
    };
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, drawType: SINGLE_ELIMINATION, eventType: TEAM_EVENT, tieFormat }],
      setState: true,
    });
    expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    const tie = matchUps.find(
      (matchUp) =>
        matchUp.matchUpType === TEAM_MATCHUP &&
        matchUp.roundNumber === 1 &&
        matchUp.sides.every((s) => s.participantId),
    );
    // side 1 wins two lines by a point, side 2 one by two: lines 2-1, the aggregate level at 142-142
    matchUps
      .filter(({ matchUpTieId }) => matchUpTieId === tie.matchUpId)
      .forEach((segment, index) => {
        const delta = deltas[index] ?? 0;
        const base = segment.matchUpFormat.startsWith('SET2') ? 10 : 20;
        const first = { setNumber: 1, side1Score: base + Math.max(delta, 0), side2Score: base + Math.max(-delta, 0) };
        const sets = segment.matchUpFormat.startsWith('SET2')
          ? [first, { setNumber: 2, side1Score: 10, side2Score: 10 }]
          : [first];
        // the line's winner: side 1 ahead, side 2 ahead, or none on a level line
        const winningSide = { [1]: 1, [-1]: 2 }[Math.sign(delta)];
        const outcome = { matchUpStatus: COMPLETED, score: { sets }, ...(winningSide ? { winningSide } : {}) };
        const result = tournamentEngine.setMatchUpStatus({ outcome, matchUpId: segment.matchUpId, drawId });
        expect(result.success).toEqual(true);
      });
    return tie;
  }

  it('is decided by its lines on a level aggregate', () => {
    const tie = directedTie();
    const after = readTie(tie);
    expect(after.score.sets[0]).toMatchObject({ side1Score: 142, side2Score: 142 });
    expect(after).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  // the side with two lines wins, whichever lines they are and whichever side it is
  it.each([
    [1, [1, -2, 1]],
    [1, [-2, 1, 1]],
    [2, [-1, -1, 2]],
    [2, [2, -1, -1]],
    [2, [-1, 2, -1]],
  ])('goes to side %s, who won two lines to one (%j)', (winningSide, deltas) => {
    const after = readTie(directedTie(deltas));
    expect(after.score.sets[0]).toMatchObject({ side1Score: 142, side2Score: 142 });
    expect(after).toMatchObject({ matchUpStatus: COMPLETED, winningSide });
  });

  // a line each: the lines name nobody, so the tie waits for a recorded decision
  it.each([[[1, -1]], [[-1, 1]]])('stays level when the lines are level too (%j)', (deltas) => {
    const tie = directedTie(deltas);
    const after = readTie(tie);
    expect(after.score.sets[0]).toMatchObject({ side1Score: 141, side2Score: 141 });
    expect(after.winningSide).toBeUndefined();
    expect(after.matchUpStatus).toEqual(IN_PROGRESS);
    const params = { matchUpId: tie.matchUpId, drawId: tie.drawId };
    let result: any = tournamentEngine.setMatchUpStatus({
      ...params,
      outcome: { matchUpStatus: COMPLETED, winningSide: 1 },
    });
    expect(result.error).toEqual(INVALID_SCORE);
    result = tournamentEngine.setMatchUpStatus({
      ...params,
      outcome: { matchUpStatus: COMPLETED, winningSide: 2, score: { overtime: decision } },
    });
    expect(result.success).toEqual(true);
    expect(readTie(tie)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  });

  // the last line played is the one that levels the aggregate: won by side 2, or itself level
  it.each([
    ['won', [0, 0, 0, 0, 1, 1, -2]],
    ['level', [1, 1, -2, 0, 0, 0, 0]],
  ])('sends the winner its lines name on when the last line is %s', (_, deltas) => {
    const tie = directedTie(deltas);
    const after = readTie(tie);
    expect(after).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    const winnerId = after.sides.find((side: any) => side.sideNumber === 1).participantId;
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    const final = matchUps.find((matchUp) => matchUp.matchUpType === TEAM_MATCHUP && matchUp.roundNumber === 2);
    expect(final.sides.map(({ participantId }: any) => participantId)).toContain(winnerId);
  });

  it('a manual winner can replace the winner the lines name on a level total', () => {
    const tie = directedTie();
    const params = { matchUpId: tie.matchUpId, drawId: tie.drawId, disableAutoCalc: true };
    let result: any = tournamentEngine.setMatchUpStatus({
      ...params,
      outcome: { matchUpStatus: COMPLETED, winningSide: 2 },
    });
    expect(result.success).toBe(true);
    expect(readTie(tie)).toMatchObject({ winningSide: 2, disableAutoCalc: true });
    result = tournamentEngine.setMatchUpStatus({ ...params, outcome: { matchUpStatus: COMPLETED, winningSide: 1 } });
    expect(result.success).toEqual(true);
    expect(readTie(tie).winningSide).toEqual(1);
  });
});
