import { CONSOLATION_RESERVATION_MISMATCH } from '@Query/drawDefinition/getDrawInconsistencies';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { BYE, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A result can leave a consolation seat holding a BYE the engine placed (`byeFromPropagation`): a `FIRST_MATCHUP`
 * reservation, once both first-round feeders of a round-2 matchUp hold a scored win, and the seat a double exit's loser
 * feeds. `resetDrawDefinition` empties the seats results filled and used to leave these BYEs standing, so the reset draw
 * reported CONSOLATION_RESERVATION_MISMATCH (expected OPEN) and carried BYE matchUps nobody could replay into.
 *
 * Reset removes every BYE a result produced, with the positions it advanced; a BYE placed by hand or by the draw's own
 * positioning carries no marker and stays. Replaying the results places each reservation again.
 */

const key = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const played = mocksEngine.generateOutcomeFromScoreString({ winningSide: 1, scoreString: '6-1 6-1' }).outcome;

function generate(drawSize: number, participantsCount = drawSize) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize, participantsCount, drawType: FIRST_MATCH_LOSER_CONSOLATION }],
    setState: true,
  });
  const drawId = tournamentRecord.events?.[0]?.drawDefinitions?.[0]?.drawId;
  if (!drawId) throw new Error('draw not generated');
  return drawId;
}

const drawMatchUps = (drawId: string) => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const at = (drawId: string, coordinate: string) => drawMatchUps(drawId).find((matchUp) => key(matchUp) === coordinate);
const consolation = (drawId: string) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find((structure: any) => structure.structureName === 'Consolation');
const byeSeats = (drawId: string, produced: boolean) =>
  consolation(drawId)
    .positionAssignments.filter((assignment: any) => assignment.bye && !!assignment.byeFromPropagation === produced)
    .map((assignment: any) => assignment.drawPosition);
const findings = (drawId: string) => tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? [];
const mismatches = (drawId: string) =>
  findings(drawId).filter((finding: any) => finding.issueType === CONSOLATION_RESERVATION_MISMATCH);
const errors = (drawId: string) => findings(drawId).filter((finding: any) => finding.severity === 'error');

function enter(drawId: string, results: [string, any][]) {
  for (const [coordinate, outcome] of results) {
    const matchUp = at(drawId, coordinate);
    const result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, drawId, outcome });
    expect(result.success).toEqual(true);
  }
}

function resetAndReplay(drawId: string, results: [string, any][]) {
  const structuralByes = byeSeats(drawId, false);
  enter(drawId, results);
  const reserved = byeSeats(drawId, true);
  expect(reserved.length).toBeGreaterThan(0);
  expect(mismatches(drawId)).toEqual([]);

  expect(tournamentEngine.resetDrawDefinition({ drawId }).success).toEqual(true);

  // the seats the results reserved are open, and every other BYE stands
  expect(byeSeats(drawId, true)).toEqual([]);
  expect(byeSeats(drawId, false)).toEqual(structuralByes);
  expect(mismatches(drawId)).toEqual([]);
  expect(findings(drawId)).toEqual([]);
  const openedMatchUps = drawMatchUps(drawId).filter(
    (matchUp) =>
      matchUp.structureName === 'Consolation' &&
      matchUp.drawPositions?.some((drawPosition) => reserved.includes(drawPosition)),
  );
  expect(openedMatchUps.length).toBeGreaterThan(0);
  for (const matchUp of openedMatchUps) expect(matchUp.matchUpStatus).not.toEqual(BYE);

  // replayed: every result lands and places the same reservations
  enter(drawId, results);
  expect(byeSeats(drawId, true)).toEqual(reserved);
  expect(byeSeats(drawId, false)).toEqual(structuralByes);
  expect(mismatches(drawId)).toEqual([]);
  expect(errors(drawId)).toEqual([]);
}

describe('resetDrawDefinition opens the consolation seats results reserved', () => {
  it('FMLC 8: a reservation after two first-round wins', () => {
    resetAndReplay(generate(8), [
      ['Main|1|1', played],
      ['Main|1|2', played],
    ]);
  });

  it('FMLC 8: reservations after two first-round wins and a double exit', () => {
    resetAndReplay(generate(8), [
      ['Main|1|1', played],
      ['Main|1|2', played],
      ['Main|1|3', played],
      ['Main|1|4', { matchUpStatus: DOUBLE_WALKOVER }],
    ]);
  });

  it('FMLC 16: reservations with consolation results and a second round played', () => {
    resetAndReplay(generate(16), [
      ['Main|1|1', played],
      ['Main|1|2', played],
      ['Main|1|3', played],
      ['Main|1|4', played],
      ['Main|2|1', played],
      ['Consolation|1|1', played],
      ['Consolation|1|2', played],
      ['Main|1|7', { matchUpStatus: DOUBLE_WALKOVER }],
    ]);
  });

  it('FMLC 16/13: the BYEs of the draw stand beside the reservations', () => {
    const drawId = generate(16, 13);
    expect(byeSeats(drawId, false).length).toBeGreaterThan(0);
    const scorable = drawMatchUps(drawId)
      .filter((matchUp) => matchUp.structureName === 'Main' && matchUp.roundNumber === 1)
      .filter((matchUp) => matchUp.matchUpStatus !== BYE)
      .map((matchUp) => key(matchUp));
    resetAndReplay(
      drawId,
      scorable.map((coordinate) => [coordinate, played]),
    );
  });

  it('a BYE placed by hand before play stays', () => {
    const drawId = generate(8);
    const main = tournamentEngine
      .getEvent({ drawId })
      .drawDefinition.structures.find((structure: any) => structure.structureName === 'Main');
    const removed = tournamentEngine.removeDrawPositionAssignment({
      structureId: main.structureId,
      replaceWithBye: true,
      drawPosition: 1,
      drawId,
    });
    expect(removed.success).toEqual(true);
    expect(byeSeats(drawId, false).length).toEqual(1);
    resetAndReplay(drawId, [
      ['Main|1|3', played],
      ['Main|1|4', played],
    ]);
  });
});
