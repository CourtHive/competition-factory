import { getTournamentRecord } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ASSIGN_BYE } from '@Constants/positionActionConstants';
import { LUCKY_DRAW } from '@Constants/drawDefinitionConstants';

// A LUCKY_DRAW holds at most one BYE (`LUCKY_DRAW_BYE_LIMIT`). An action positionActions offers must succeed when
// its payload is submitted unchanged, so a BYE is not offered once the draw already holds its one BYE.

function generateLuckyDraw(drawSize: number, participantsCount = drawSize) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: LUCKY_DRAW, participantsCount, drawSize }],
    setState: true,
    nonRandom: 1,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[0];
  return { drawId, structureId };
}

function positionAssignments(drawId: string) {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return drawDefinition.structures[0].positionAssignments;
}

function byeActions(drawId: string, structureId: string, drawPosition: number) {
  const result: any = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
  expect(result.success).toEqual(true);
  return result.validActions.filter((action) => action.type === ASSIGN_BYE);
}

describe('LUCKY_DRAW BYE offers agree with the BYE limit', () => {
  it('does not offer a BYE at an occupied drawPosition once the draw holds its one BYE', () => {
    // a LUCKY_DRAW of 7 has 8 drawPositions; 7 participants leave exactly one BYE
    const { drawId, structureId } = generateLuckyDraw(7);
    const assignments = positionAssignments(drawId);
    expect(assignments.filter((assignment) => assignment.bye).length).toEqual(1);
    const occupied = assignments.find((assignment) => assignment.participantId);

    expect(byeActions(drawId, structureId, occupied.drawPosition)).toEqual([]);
  });

  it('does not offer a BYE at an empty drawPosition once the draw holds its one BYE', () => {
    const { drawId, structureId } = generateLuckyDraw(7);
    const occupied = positionAssignments(drawId).find((assignment) => assignment.participantId);

    // emptying a seat leaves the BYE in place
    const result: any = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: occupied.drawPosition,
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(positionAssignments(drawId).filter((assignment) => assignment.bye).length).toEqual(1);

    expect(byeActions(drawId, structureId, occupied.drawPosition)).toEqual([]);
  });

  it('still offers a BYE while the draw holds none, and the offer succeeds unchanged', () => {
    // an even LUCKY_DRAW holds no BYE
    const { drawId, structureId } = generateLuckyDraw(8);
    expect(positionAssignments(drawId).some((assignment) => assignment.bye)).toEqual(false);

    const [offered] = byeActions(drawId, structureId, 4);
    expect(offered).toBeDefined();
    const result: any = tournamentEngine[offered.method](offered.payload);
    expect(result.success).toEqual(true);

    // the draw now holds its one BYE: no other seat is offered a second
    const others = positionAssignments(drawId).filter((assignment) => !assignment.bye);
    for (const { drawPosition } of others) {
      expect(byeActions(drawId, structureId, drawPosition)).toEqual([]);
    }
  });

  it.each([4, 5, 6, 7, 8, 9, 11, 12, 13, 16, 17, 31, 32])(
    'every BYE action offered in a LUCKY_DRAW of %s succeeds when submitted unchanged',
    (drawSize) => {
      // an odd draw holds its BYE from generation; an even draw entered one short holds one too
      const participantsCounts = drawSize % 2 ? [drawSize] : [drawSize, drawSize - 1];
      for (const participantsCount of participantsCounts) {
        const { drawId, structureId } = generateLuckyDraw(drawSize, participantsCount);
        const drawPositions = positionAssignments(drawId).map((assignment) => assignment.drawPosition);

        for (const drawPosition of drawPositions) {
          for (const offered of byeActions(drawId, structureId, drawPosition)) {
            const snapshot = structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));
            const result: any = tournamentEngine[offered.method](offered.payload);
            expect(
              result.error,
              `drawSize ${drawSize}, ${participantsCount} entered, drawPosition ${drawPosition}`,
            ).toBeUndefined();
            expect(result.success).toEqual(true);
            expect(positionAssignments(drawId).filter((assignment) => assignment.bye).length).toBeLessThanOrEqual(1);
            tournamentEngine.setState(snapshot);
          }
        }
      }
    },
  );
});
