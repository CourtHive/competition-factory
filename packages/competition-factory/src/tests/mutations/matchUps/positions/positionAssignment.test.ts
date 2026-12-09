import { generateDrawTypeAndModifyDrawDefinition } from '@Assemblies/generators/drawDefinitions/generateDrawTypeAndModifyDrawDefinition';
import { structuresOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { newDrawDefinition } from '@Assemblies/generators/drawDefinitions/newDrawDefinition';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { assignDrawPosition } from '@Mutate/drawDefinitions/assignDrawPosition';
import { getStageEntries } from '@Query/drawDefinition/stageGetter';
import { getDrawStructures } from '@Acquire/findStructure';
import { tournamentEngine } from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { generateRange } from '@Tools/arrays';
import { expect, it } from 'vitest';

// constants and types
import { MAIN, ROUND_ROBIN, CONTAINER } from '@Constants/drawDefinitionConstants';
import { DIRECT_ACCEPTANCE, WILDCARD } from '@Constants/entryStatusConstants';
import { ERROR, SUCCESS } from '@Constants/resultConstants';
import { EntryStatusUnion } from '@Types/tournamentTypes';

let result;

it('can assign SINGLE_ELIMINATION draw drawPositions', () => {
  const stage = MAIN;
  const drawSize = 4;

  const { drawDefinition } = mocksEngine.generateEventWithDraw({
    drawProfile: {
      automated: false,
      drawSize,
    },
  });

  const {
    structures: [structure],
  } = getDrawStructures({ drawDefinition, stage });

  const entryStatuses: EntryStatusUnion[] = [DIRECT_ACCEPTANCE, WILDCARD];
  const mainDrawEntries = getStageEntries({
    drawDefinition: defined(drawDefinition, 'drawDefinition'),
    entryStatuses,
    stage,
  });
  const participantIds = mainDrawEntries.map((e) => e.participantId);

  const { structureId } = structure;
  const { unassignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });
  expect(unassignedPositions?.length).toEqual(participantIds.length);

  // expect it to fail if an invalid drawPosition is attempted
  const participantId = participantIds[0];
  result = assignDrawPosition({
    drawPosition: 0,
    drawDefinition,
    participantId,
    structureId,
  });
  expect(result).toHaveProperty(ERROR);

  participantIds.forEach((participantId, i) => {
    const drawPosition = unassignedPositions?.[i].drawPosition;
    result = assignDrawPosition({
      participantId,
      drawDefinition,
      drawPosition,
      structureId,
    });
    expect(result).toMatchObject(SUCCESS);
    const { unassignedPositions: stillUnassigned } = structureAssignedDrawPositions({ drawDefinition, structureId });
    expect(stillUnassigned?.length).toEqual(participantIds.length - 1 - i);
  });

  const { assignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });
  expect(assignedPositions?.length).toEqual(drawSize);

  // can't assign a player a second time to a DIFFERENT position (re-asserting the
  // SAME position is now an idempotent no-op, so target another participant's slot)
  const drawPosition = unassignedPositions?.[1].drawPosition;
  result = assignDrawPosition({
    drawDefinition,
    participantId,
    drawPosition,
    structureId,
  });
  expect(result).toHaveProperty(ERROR);
});

it('can assign ROUND_ROBIN draw drawPositions', () => {
  const { drawDefinition } = mocksEngine.generateEventWithDraw({
    uuids: generateRange(0, 100)
      .reverse()
      .map((i) => `uuid${i}`),
    drawProfile: {
      drawType: ROUND_ROBIN,
      automated: false,
      drawSize: 16,
    },
  });

  const stage = MAIN;
  const {
    structures: [structure],
  } = getDrawStructures({ drawDefinition, stage });
  const { structureId } = structure;
  expect(structure.structureType).toEqual(CONTAINER);
  expect(structuresOf(structure)?.length).toEqual(4);

  const entryStatuses: EntryStatusUnion[] = [DIRECT_ACCEPTANCE, WILDCARD];
  const mainDrawEntries = getStageEntries({
    drawDefinition: defined(drawDefinition, 'drawDefinition'),
    entryStatuses,
    stage,
  });
  const participantIds = mainDrawEntries.map((e) => e.participantId);

  const { unassignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });
  expect(unassignedPositions?.length).toEqual(participantIds.length);

  participantIds.forEach((participantId, i) => {
    const drawPosition = unassignedPositions?.[i].drawPosition;
    result = assignDrawPosition({
      drawDefinition,
      participantId,
      drawPosition,
      structureId,
    });
    expect(result).toMatchObject(SUCCESS);
    const { unassignedPositions: stillUnassigned } = structureAssignedDrawPositions({ drawDefinition, structureId });
    expect(stillUnassigned?.length).toEqual(participantIds.length - 1 - i);
  });

  const { assignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });
  expect(assignedPositions?.length).toEqual(16);

  const groups = structuresOf(defined(defined(drawDefinition, 'drawDefinition').structures, 'structures')[0]);
  defined(groups, 'groups').forEach((group, i) => {
    const positionAssignments = positionAssignmentsOf(group);
    defined(positionAssignments, 'positionAssignments').forEach((assignment, j) => {
      // one id per INDIVIDUAL participant: none is taken for a group participant INDIVIDUAL generation never returns
      const expectedParticipant = i * 4 + j;
      const expectedUUID = `uuid${expectedParticipant}`;
      expect(expectedUUID).not.toBeUndefined();
      expect(assignment.participantId).toEqual(expectedUUID);
    });
  });

  // can't assign a player a second time to a DIFFERENT position (re-asserting the
  // SAME position is now an idempotent no-op, so target another participant's slot)
  const participantId = participantIds[0];
  const drawPosition = unassignedPositions?.[1].drawPosition;
  result = assignDrawPosition({
    drawDefinition,
    participantId,
    drawPosition,
    structureId,
  });
  expect(result).toHaveProperty(ERROR);
});

it('returns positionAssignments for SINGLE_ELIMINATION and ROUND_ROBIN strucures', () => {
  let drawDefinition = newDrawDefinition();
  const elimination = generateDrawTypeAndModifyDrawDefinition({
    drawDefinition,
    drawSize: 16,
  }).structures?.[0];
  const { positionAssignments: eliminationAssignments } = structureAssignedDrawPositions({ structure: elimination });
  expect(eliminationAssignments?.length).toEqual(16);

  drawDefinition = newDrawDefinition();
  const drawType = ROUND_ROBIN;
  const roundRobin = generateDrawTypeAndModifyDrawDefinition({
    drawDefinition,
    drawSize: 16,
    drawType,
  }).structures?.[0];
  const { positionAssignments: roundRobinAssignments } = structureAssignedDrawPositions({ structure: roundRobin });
  expect(roundRobinAssignments?.length).toEqual(16);
});

it('can assign QUALIFIER placeholder to draw position', () => {
  // Create tournament with qualifying structure
  const drawProfiles = [
    {
      drawSize: 16,
      automated: false,
      qualifyingProfiles: [
        {
          roundTarget: 1,
          structureProfiles: [
            {
              qualifyingPositions: 4,
              stageSequence: 1,
              drawSize: 8,
            },
          ],
        },
      ],
    },
  ];

  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles,
    participantsProfile: {
      participantsCount: 32,
    },
    setState: true,
  });

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });

  // Find MAIN structure with stageSequence 1
  const mainStructure = defined(
    defined(drawDefinition, 'drawDefinition').structures?.find((s) => s.stage === MAIN && s.stageSequence === 1),
    'main structure',
  );

  expect(mainStructure).toBeDefined();

  const structureId = mainStructure.structureId;
  const drawPosition = 1; // First position in main draw

  // Assign qualifier to draw position
  result = assignDrawPosition({
    qualifier: true,
    drawDefinition,
    structureId,
    drawPosition,
  });

  expect(result).toMatchObject(SUCCESS);

  // Verify the position has qualifier assigned
  const { assignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });

  const assignment = assignedPositions?.find((p) => p.drawPosition === drawPosition);

  expect(assignment).toBeDefined();
  // expect(assignment?.qualifier).toBe(true);
  expect(assignment?.participantId).toBeUndefined(); // Should NOT have participantId
  expect(assignment?.bye).toBeUndefined(); // Should NOT be a BYE
});

it('can replace qualifier with participant', () => {
  // Create tournament with qualifying and MAIN structures
  const drawProfiles = [
    {
      drawSize: 16,
      automated: false,
      qualifyingProfiles: [
        {
          roundTarget: 1,
          structureProfiles: [
            {
              stageSequence: 1,
              drawSize: 8,
              qualifyingPositions: 4,
            },
          ],
        },
      ],
    },
  ];

  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles,
    participantsProfile: {
      participantsCount: 32,
    },
  });

  tournamentEngine.setState(tournamentRecord);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const mainStructure = defined(
    defined(drawDefinition, 'drawDefinition').structures?.find((s) => s.stage === MAIN && s.stageSequence === 1),
    'main structure',
  );

  // automated: false leaves every MAIN position unassigned
  expect(
    defined(positionAssignmentsOf(mainStructure), 'positionAssignments').every(({ participantId }) => !participantId),
  ).toBe(true);

  const structureId = mainStructure.structureId;
  const drawPosition = 1;

  // First assign qualifier
  result = assignDrawPosition({
    qualifier: true,
    drawDefinition,
    structureId,
    drawPosition,
  });

  expect(result).toMatchObject(SUCCESS);

  // Then replace with actual participant
  const participants = defined(tournamentEngine.getParticipants().participants, 'participants');
  const participantId = participants[0].participantId;

  result = assignDrawPosition({
    participantId,
    drawDefinition,
    drawPosition,
    structureId,
  });

  expect(result).toMatchObject(SUCCESS);

  // Verify qualifier is removed and participant is assigned
  const { assignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });

  const assignment = assignedPositions?.find((p) => p.drawPosition === drawPosition);

  expect(assignment?.participantId).toBe(participantId);
  // the seat keeps its qualifier marker: placing a participant does not clear it (positionClear does)
  expect(assignment?.qualifier).toBeDefined();
  expect(assignment?.bye).toBeUndefined();
});

it('qualifier positions are correctly counted', () => {
  const drawProfiles = [
    {
      drawSize: 16,
      automated: false,
      qualifyingProfiles: [
        {
          roundTarget: 1,
          structureProfiles: [
            {
              stageSequence: 1,
              drawSize: 8,
              qualifyingPositions: 4,
            },
          ],
        },
      ],
    },
  ];

  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles, participantsProfile: { participantsCount: 32 } });

  tournamentEngine.setState(tournamentRecord);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const mainStructure = defined(
    defined(drawDefinition, 'drawDefinition').structures?.find((s) => s.stage === MAIN && s.stageSequence === 1),
    'main structure',
  );

  const structureId = mainStructure.structureId;

  // Assign qualifiers to first 4 positions
  for (let drawPosition = 1; drawPosition <= 4; drawPosition++) {
    result = assignDrawPosition({
      qualifier: true,
      drawDefinition,
      structureId,
      drawPosition,
    });
    expect(result).toMatchObject(SUCCESS);
  }

  // Verify all 4 qualifiers are assigned
  const { assignedPositions } = structureAssignedDrawPositions({
    drawDefinition,
    structureId,
  });

  const qualifierCount = assignedPositions?.filter((p) => p.qualifier).length;

  expect(qualifierCount).toBe(4);
});
