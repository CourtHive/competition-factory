import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { MISSING_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

/**
 * A record can store a matchUp that lists fewer drawPositions than it has sides: a COMPASS South round whose matchUp
 * lists only the seat its first loser took. A double exit in West then sends a BYE to the other side of that matchUp,
 * which names no seat for it. The BYE was written as an assignment with no drawPosition, and a clear left it there.
 * The write is now refused, and the draw is left as it was.
 */
function scenario({ trimmed }: { trimmed: boolean }) {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawType: COMPASS, drawSize: 8 }] });
  tournamentEngine.setState(tournamentRecord);
  const matchUpAt = (structureName: string, roundNumber: number, roundPosition: number) =>
    tournamentEngine
      .allDrawMatchUps({ inContext: true, drawId })
      .matchUps.find(
        (matchUp: any) =>
          matchUp.structureName === structureName &&
          matchUp.roundNumber === roundNumber &&
          matchUp.roundPosition === roundPosition,
      );
  for (const roundPosition of [1, 2, 3, 4]) {
    const { matchUpId } = matchUpAt('East', 1, roundPosition);
    expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).success).toEqual(true);
  }
  const { matchUpId: firstWest } = matchUpAt('West', 1, 1);
  expect(
    tournamentEngine.setMatchUpStatus({ drawId, matchUpId: firstWest, outcome: { winningSide: 1 } }).success,
  ).toEqual(true);

  if (trimmed) {
    // South stores only the seat West|1|1's loser took, in its assignments and in its matchUp
    const record: any = tournamentEngine.getTournament().tournamentRecord;
    const south = record.events[0].drawDefinitions[0].structures.find(
      (structure: any) => structure.structureName === 'South',
    );
    south.positionAssignments = south.positionAssignments.filter((assignment: any) => assignment.participantId);
    expect(south.positionAssignments.length).toEqual(1);
    const [{ drawPosition: seated }] = south.positionAssignments;
    for (const matchUp of south.matchUps) matchUp.drawPositions = [seated];
    tournamentEngine.setState(record);
  }

  return { drawId, matchUpId: matchUpAt('West', 1, 2).matchUpId };
}

const drawOf = (drawId: string) => structuredClone(tournamentEngine.getEvent({ drawId }).drawDefinition);
const assignmentsOf = (drawDefinition: any) =>
  drawDefinition.structures.flatMap((structure: any) => structure.positionAssignments ?? []);

describe('a BYE sent to a side its matchUp lists no seat for', () => {
  it.each([false, true])('is refused, and writes nothing (propagateExitStatus: %s)', (propagateExitStatus) => {
    const { drawId, matchUpId } = scenario({ trimmed: true });
    const before = drawOf(drawId);

    const result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
      propagateExitStatus,
      matchUpId,
      drawId,
    });
    expect(result.error).toEqual(MISSING_DRAW_POSITION);

    const after = drawOf(drawId);
    expect(after).toEqual(before);
    for (const assignment of assignmentsOf(after)) expect(Number.isInteger(assignment.drawPosition)).toEqual(true);
  });

  it('is placed as before where the matchUp lists the seat', () => {
    const { drawId, matchUpId } = scenario({ trimmed: false });
    const result: any = tournamentEngine.setMatchUpStatus({
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
      matchUpId,
      drawId,
    });
    expect(result.error).toBeUndefined();

    const south = drawOf(drawId).structures.find((structure: any) => structure.structureName === 'South');
    expect(south.positionAssignments.find((assignment: any) => assignment.bye)?.drawPosition).toEqual(2);
    for (const assignment of assignmentsOf(drawOf(drawId)))
      expect(Number.isInteger(assignment.drawPosition)).toEqual(true);
  });

  it('is refused when placed by hand without a drawPosition', () => {
    const { drawId } = scenario({ trimmed: false });
    const before = drawOf(drawId);
    const south = before.structures.find((structure: any) => structure.structureName === 'South');
    const result: any = tournamentEngine.assignDrawPositionBye({
      structureId: south.structureId,
      drawPosition: undefined,
      drawId,
    });
    expect(result.error).toBeDefined();
    expect(drawOf(drawId)).toEqual(before);
  });
});
