import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';

// A round robin group's seat is removed through the group's container, as it is placed: given the group's own
// structureId, the removal ends exactly as given the container's. Before, it took the elimination path and stripped
// drawPositions from the group's round 2 and 3 matchUps (found by randomized testing).

function generate() {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: ROUND_ROBIN, structureOptions: { groupSize: 4 }, drawSize: 8 }],
    setState: true,
    nonRandom: 1,
  });
  const container = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
  return { drawId, container };
}

/** each group's seats and, per matchUp, its round and drawPositions: everything a removal may change */
function shape(drawId: string) {
  const container = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  return container.structures.map((group, index) => ({
    index,
    seats: group.positionAssignments.map(({ drawPosition, participantId, bye }) => ({
      drawPosition,
      participant: !!participantId,
      bye: !!bye,
    })),
    matchUps: matchUps
      .filter((matchUp) => matchUp.structureId === group.structureId)
      .map(({ roundNumber, roundPosition, drawPositions, matchUpStatus }) => ({
        drawPositions: [...(drawPositions ?? [])].sort(),
        roundPosition,
        matchUpStatus,
        roundNumber,
      }))
      .sort((a, b) => a.roundNumber - b.roundNumber || a.roundPosition - b.roundPosition),
  }));
}

function clean(drawId: string) {
  expect(tournamentEngine.getDrawInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
  expect(tournamentEngine.getStructureInconsistencies({ drawId }).inconsistencies ?? []).toEqual([]);
  for (const group of shape(drawId)) {
    for (const matchUp of group.matchUps) expect(matchUp.drawPositions.length).toEqual(2);
  }
}

describe("a round robin group's seat removed through the group", () => {
  for (const replaceWithBye of [false, true])
    it(`ends as removed through the container${replaceWithBye ? ', replaced with a BYE' : ''}`, () => {
      const throughContainer = generate();
      const group = throughContainer.container.structures[0];
      const drawPosition = group.positionAssignments[0].drawPosition;
      let result: any = tournamentEngine.removeDrawPositionAssignment({
        structureId: throughContainer.container.structureId,
        drawId: throughContainer.drawId,
        replaceWithBye,
        drawPosition,
      });
      expect(result.success).toEqual(true);
      const expected = shape(throughContainer.drawId);
      clean(throughContainer.drawId);

      const throughGroup = generate();
      result = tournamentEngine.removeDrawPositionAssignment({
        structureId: throughGroup.container.structures[0].structureId,
        drawId: throughGroup.drawId,
        replaceWithBye,
        drawPosition,
      });
      expect(result.success).toEqual(true);
      expect(shape(throughGroup.drawId)).toEqual(expected);
      clean(throughGroup.drawId);
    });

  it("refuses another group's seat and writes nothing", () => {
    const { drawId, container } = generate();
    const [group, other] = container.structures;
    const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const result = tournamentEngine.removeDrawPositionAssignment({
      drawPosition: other.positionAssignments[0].drawPosition,
      structureId: group.structureId,
      drawId,
    });
    expect(result.error).toEqual(INVALID_DRAW_POSITION);
    expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
    clean(drawId);
  });
});
