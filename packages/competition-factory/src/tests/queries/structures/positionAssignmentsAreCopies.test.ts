import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

// A query result is the caller's: what the engine does next does not change it. getPositionAssignments returned the
// structure's own assignment objects, so removing an assignment emptied the one the caller already held.

it.each([SINGLE_ELIMINATION, ROUND_ROBIN])(
  'the assignments read from a %s structure are unchanged by a later removal',
  (drawType) => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawType }], setState: true });
    const structureId: string = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;

    const read = () => tournamentEngine.getPositionAssignments({ drawId, structureId });
    const before = read();
    expect(before.positionAssignments.length).toEqual(8);
    const held = before.positionAssignments[0];
    const { drawPosition, participantId } = held;
    expect(participantId).toBeDefined();
    const snapshot = structuredClone(before.positionAssignments);

    const result: any = tournamentEngine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });
    expect(result.success).toEqual(true);

    // the record changed ...
    const after = read().positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition);
    expect(after.participantId).toBeUndefined();
    // ... the earlier result did not
    expect(held.participantId).toEqual(participantId);
    expect(before.positionAssignments).toEqual(snapshot);
  },
);

it('editing a result does not change the record', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
  const structureId: string = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
  const { positionAssignments } = tournamentEngine.getPositionAssignments({ drawId, structureId });
  const participantId = positionAssignments[0].participantId;
  positionAssignments[0].participantId = 'edited';
  positionAssignments.pop();

  const reread = tournamentEngine.getPositionAssignments({ drawId, structureId }).positionAssignments;
  expect(reread.length).toEqual(8);
  expect(reread[0].participantId).toEqual(participantId);
});
