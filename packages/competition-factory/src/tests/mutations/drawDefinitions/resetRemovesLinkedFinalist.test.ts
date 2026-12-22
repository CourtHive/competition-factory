import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';

/**
 * A DOUBLE_ELIMINATION Backdraw winner re-enters the Main final under the Main position they started
 * from. The reset clears every result, so nobody has won the Backdraw and the final holds nobody.
 *
 * The finalist used to survive when they had left Main before its semi-final: their position was in
 * no feeder of the final, so the reset did not read it as delivered by a result. The next winner of
 * their first Main matchUp then stood in the semi-final and in the final it had not been won for.
 */

const DRAW_ID = 'linkedFinalistDraw';

const violations = () => drawInvariants(tournamentEngine.getTournament().tournamentRecord);

function stored(structureName: string, roundNumber: number, roundPosition: number) {
  const { drawDefinition }: any = tournamentEngine.getEvent({ drawId: DRAW_ID });
  const structure = drawDefinition.structures.find((candidate: any) => candidate.structureName === structureName);
  return structure.matchUps.find((m: any) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);
}

function sides(structureName: string, roundNumber: number, roundPosition: number) {
  const { matchUpId } = stored(structureName, roundNumber, roundPosition);
  const { matchUps }: any = tournamentEngine.allDrawMatchUps({ drawId: DRAW_ID, inContext: true });
  const matchUp = matchUps.find((candidate: any) => candidate.matchUpId === matchUpId);
  return matchUp.sides.map((side: any) => side.participantId);
}

function setStatus(structureName: string, roundNumber: number, roundPosition: number, outcome: any) {
  const { matchUpId } = stored(structureName, roundNumber, roundPosition);
  const params = { drawId: DRAW_ID, matchUpId, outcome, propagateExitStatus: true };
  const result: any = tournamentEngine.setMatchUpStatus(params);
  expect(result.success).toBe(true);
}

function play(structureName: string, roundNumber: number, roundPosition: number, winningSide: number) {
  const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide });
  setStatus(structureName, roundNumber, roundPosition, outcome);
}

it('a reset takes the Backdraw winner out of the Main final', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 4, drawId: DRAW_ID }],
    setState: true,
  });

  play('Main', 1, 1, 1); // position 2 leaves Main in the first round
  play('Main', 1, 2, 1);
  play('Backdraw', 1, 1, 1); // position 2 beats position 4
  play('Main', 2, 1, 1);
  play('Backdraw', 2, 1, 2); // position 2 beats position 3 and wins the Backdraw

  expect(stored('Main', 2, 1).drawPositions).toEqual([1, 3]);
  expect(stored('Main', 3, 1).drawPositions).toEqual([1, 2]);
  expect(violations()).toEqual([]);

  const result: any = tournamentEngine.resetDrawDefinition({ drawId: DRAW_ID });
  expect(result.success).toBe(true);

  expect(stored('Main', 2, 1).drawPositions).toEqual([]);
  expect(stored('Main', 3, 1).drawPositions).toEqual([]);
  expect(sides('Main', 3, 1)).toEqual([undefined, undefined]);
  expect(violations()).toEqual([]);

  // position 2 now wins the matchUp they lost: they stand in the semi-final and nowhere beyond it
  play('Main', 1, 1, 2);
  expect(stored('Main', 2, 1).drawPositions).toEqual([2]);
  expect(stored('Main', 3, 1).drawPositions).toEqual([]);
  expect(violations()).toEqual([]);

  // the replayed draw delivers its own Backdraw winner to the final
  play('Main', 1, 2, 1);
  play('Backdraw', 1, 1, 1);
  play('Main', 2, 1, 1);
  play('Backdraw', 2, 1, 2);
  expect(stored('Main', 3, 1).drawPositions).toEqual([1, 2]);
  expect(violations()).toEqual([]);
});

it('a reset takes out a finalist who won the Backdraw without playing it (seed 5847)', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 5, drawId: DRAW_ID }],
    nonRandom: 5847,
    setState: true,
  });

  const retired = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-2', winningSide: 1 }).outcome;
  setStatus('Main', 2, 2, { ...retired, matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } });
  setStatus('Main', 1, 2, { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } });
  setStatus('Main', 2, 1, { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } });

  // position 6 walks over into the final; position 8, who retired to them, comes back through the Backdraw's BYEs
  expect(stored('Main', 3, 1).drawPositions).toEqual([6]);
  expect(stored('Main', 4, 1).drawPositions).toEqual([6, 8]);

  const result: any = tournamentEngine.resetDrawDefinition({ drawId: DRAW_ID });
  expect(result.success).toBe(true);

  expect(stored('Main', 3, 1).drawPositions).toEqual([]);
  expect(stored('Main', 4, 1).drawPositions).toEqual([]);
  expect(violations()).toEqual([]);

  setStatus('Main', 2, 2, { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } });
  expect(stored('Main', 3, 1).drawPositions).toEqual([8]);
  expect(stored('Main', 4, 1).drawPositions).toEqual([]);
  expect(violations()).toEqual([]);
});
