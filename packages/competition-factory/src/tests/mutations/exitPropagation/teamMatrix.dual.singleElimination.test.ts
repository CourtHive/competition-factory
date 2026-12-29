import { TEAM_DUAL_CELLS, runMatrixCell } from '@Tests/testHarness/exitPropagation/matrixCells';
import { getDrawMatchUps } from '@Tests/testHarness/exitPropagation/transitions';
import { expect, test } from 'vitest';
import { COMPLETED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { runTeamMatrixSlice } from '@Tests/testHarness/exitPropagation/teamMatrixSlice';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

// One slice of the TEAM exit-propagation matrix (see teamMatrix.test.ts): the dual arm, SINGLE_ELIMINATION.
runTeamMatrixSlice('dual', SINGLE_ELIMINATION);

test('dual exits stay on teams and ordinary winners come from two lines', () => {
  const drawId = 'dual-exits';
  const cell = TEAM_DUAL_CELLS.find(
    (item) =>
      item.drawType === SINGLE_ELIMINATION &&
      item.exitStatus === WALKOVER &&
      item.participantsCount === 8 &&
      item.drawSize === 8,
  )!;
  expect(runMatrixCell(cell, drawId)).toEqual([]);
  const matches = getDrawMatchUps(drawId);
  const teams = matches.filter((match) => !match.collectionId);
  const played = teams.filter((match) => match.matchUpStatus === COMPLETED);
  expect(teams.filter((match) => match.matchUpStatus === WALKOVER)).toHaveLength(3);
  expect(played).toHaveLength(4);
  for (const team of played) {
    const lines = matches.filter((match) => match.matchUpTieId === team.matchUpId && match.winningSide);
    expect(lines.map((line) => line.winningSide)).toEqual([team.winningSide, team.winningSide]);
  }
});
