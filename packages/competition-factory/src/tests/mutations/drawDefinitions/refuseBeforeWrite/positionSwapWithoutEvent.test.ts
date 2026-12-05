import { swapDrawPositionAssignments } from '@Mutate/matchUps/drawPositions/positionSwap';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { MISSING_EVENT } from '@Constants/errorConditionConstants';
import type { Event } from '@Types/tournamentTypes';

it('refuses a swap without an event instead of throwing, and writes nothing', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
  });
  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[0];
  const before = structuredClone(drawDefinition);

  const result = swapDrawPositionAssignments({
    event: undefined as unknown as Event,
    drawPositions: [1, 3],
    tournamentRecord,
    drawDefinition,
    structureId,
  });
  expect(result.error).toEqual(MISSING_EVENT);
  expect(drawDefinition).toEqual(before);
});
