import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { COMPLETED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

// The produced walkover stands until the original exit is withdrawn. Once it is withdrawn,
// the team that advanced automatically must come back from the final in either order.
// DOMINANT_DUO plays its doubles as one eight-game set (SET1-S:8/TB7) and its singles best of three
const played = (line: any) => ({
  score: {
    sets: line.matchUpFormat?.startsWith('SET1-S:8')
      ? [{ side1Score: 8, side2Score: 3, winningSide: 1 }]
      : [
          { side1Score: 6, side2Score: 3, winningSide: 1 },
          { side1Score: 6, side2Score: 3, winningSide: 1 },
        ],
  },
  winningSide: 1,
});

const all = (drawId: string): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const dual = (drawId: string, roundNumber: number, roundPosition: number) =>
  all(drawId).find((m) => !m.collectionId && m.roundNumber === roundNumber && m.roundPosition === roundPosition);
const teams = (matchUp: any) => (matchUp.sides ?? []).map((side: any) => side.participantId).filter(Boolean);

function scoreLines(drawId: string, dualMatchUp: any, count: number) {
  const lines = all(drawId).filter((m) => m.matchUpTieId === dualMatchUp.matchUpId && !m.winningSide);
  for (const line of lines.slice(0, count)) {
    const result: any = tournamentEngine.setMatchUpStatus({ matchUpId: line.matchUpId, drawId, outcome: played(line) });
    expect(result.success).toEqual(true);
  }
}

function generate(drawId: string) {
  setSubscriptions({});
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawId, drawType: SINGLE_ELIMINATION, drawSize: 8, eventType: TEAM, tieFormat: resolveTieFormat(DOMINANT_DUO) },
    ],
    nonRandom: 300001,
    setState: true,
  });
  const lineUps: any = generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true });
  expect(lineUps.success).toEqual(true);
}

it('unwinds the produced walkover when the double exit is cleared over a scored line', () => {
  const drawId = 'dual-dw-lines';
  generate(drawId);

  // the neighbouring dual completes first, so its winner is already waiting in 2|1
  scoreLines(drawId, dual(drawId, 1, 1), 2);
  const [teamA] = teams(dual(drawId, 2, 1));
  expect(teamA).toBeDefined();

  let result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: dual(drawId, 1, 2).matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);

  // CONTROL: the arrangement under test — the double exit produced a walkover for team A, advanced
  expect(dual(drawId, 2, 1).matchUpStatus).toEqual(WALKOVER);
  expect(dual(drawId, 2, 1).winningSide).toEqual(1);
  expect(teams(dual(drawId, 3, 1))).toEqual([teamA]);

  scoreLines(drawId, dual(drawId, 1, 2), 1);
  expect(dual(drawId, 2, 1).matchUpStatus).toBe(WALKOVER);
  expect(teams(dual(drawId, 3, 1))).toEqual([teamA]);
  const withdraw = (drawId: string) =>
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: dual(drawId, 1, 2).matchUpId,
      outcome: { matchUpStatus: TO_BE_PLAYED },
    });
  expect(withdraw(drawId).success).toBe(true);
  expect(dual(drawId, 2, 1).matchUpStatus, 'the produced walkover is withdrawn').toEqual(TO_BE_PLAYED);
  expect(dual(drawId, 2, 1).winningSide).toBeUndefined();
  expect(teams(dual(drawId, 3, 1)), 'and team A is taken back out of the final').toEqual([]);

  scoreLines(drawId, dual(drawId, 1, 2), 1);
  expect(dual(drawId, 1, 2).matchUpStatus).toEqual(COMPLETED);
  const [teamB] = teams(dual(drawId, 1, 2));
  expect(dual(drawId, 2, 1).matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(teams(dual(drawId, 2, 1)).sort((a, b) => a.localeCompare(b))).toEqual(
    [teamA, teamB].sort((a, b) => a.localeCompare(b)),
  );
  expect(teams(dual(drawId, 3, 1))).toEqual([]);

  // THE INVARIANT: the benign order — lines scored before anyone reached 2|1 — ends the same way
  const control = 'dual-dw-lines-control';
  generate(control);
  result = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: dual(control, 1, 2).matchUpId,
    drawId: control,
  });
  expect(result.success).toEqual(true);
  scoreLines(control, dual(control, 1, 2), 2);
  expect(withdraw(control).success).toBe(true);
  scoreLines(control, dual(control, 1, 1), 2);
  expect(dual(control, 2, 1).matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(teams(dual(control, 2, 1))).toHaveLength(2);
  expect(teams(dual(control, 3, 1))).toEqual([]);
});

it('keeps the played final when a line is recorded under a double walkover', () => {
  const drawId = 'dual-dw-active';
  generate(drawId);

  scoreLines(drawId, dual(drawId, 1, 1), 2);
  let result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: DOUBLE_WALKOVER },
    matchUpId: dual(drawId, 1, 2).matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
  // the other half plays through and the walkover winner plays — and wins — the final
  scoreLines(drawId, dual(drawId, 1, 3), 2);
  scoreLines(drawId, dual(drawId, 1, 4), 2);
  scoreLines(drawId, dual(drawId, 2, 2), 2);
  scoreLines(drawId, dual(drawId, 3, 1), 2);

  // CONTROL: the arrangement under test
  const finalBefore = dual(drawId, 3, 1);
  expect(finalBefore.matchUpStatus).toEqual(COMPLETED);
  expect(dual(drawId, 2, 1).matchUpStatus).toEqual(WALKOVER);

  const [line] = all(drawId).filter((m) => m.matchUpTieId === dual(drawId, 1, 2).matchUpId);
  result = tournamentEngine.setMatchUpStatus({ matchUpId: line.matchUpId, drawId, outcome: played(line) });
  expect(result.success).toBe(true);
  expect(all(drawId).find((m) => m.matchUpId === line.matchUpId).winningSide).toBe(1);
  expect(
    tournamentEngine.setMatchUpStatus({
      drawId,
      matchUpId: dual(drawId, 1, 2).matchUpId,
      outcome: { matchUpStatus: TO_BE_PLAYED },
    }).error,
  ).toBeDefined();

  // The dual, the walkover and the played final all stand.
  expect(dual(drawId, 1, 2).matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(dual(drawId, 2, 1).matchUpStatus).toEqual(WALKOVER);
  const finalAfter = dual(drawId, 3, 1);
  expect(finalAfter.matchUpStatus).toEqual(COMPLETED);
  expect(finalAfter.winningSide).toEqual(finalBefore.winningSide);
  expect(teams(finalAfter)).toEqual(teams(finalBefore));
  expect(tournamentEngine.getDrawInconsistencies({ drawId })?.inconsistencies ?? []).toEqual([]);
});
