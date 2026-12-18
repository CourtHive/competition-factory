import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { walks } from '@Tests/testHarness/outcome/drawTransitions';
import { getTournamentRecords } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { CONTAINER, PLAYOFF, ROUND_ROBIN_WITH_PLAYOFF } from '@Constants/drawDefinitionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';

const drawId = 'forward-seats';
const structureOptions = {
  groupSize: 4,
  playoffGroups: [
    { finishingPositions: [1, 2], structureName: 'Gold', drawType: PLAYOFF },
    { finishingPositions: [3, 4], structureName: 'Silver', drawType: PLAYOFF },
  ],
};

function ready(record: Tournament) {
  const draw = record.events![0].drawDefinitions![0];
  return draw
    .structures!.flatMap((parent) => (parent.structureType === CONTAINER ? parent.structures : [parent]))
    .flatMap((s) => {
      if (s.structureType === CONTAINER) return [];
      const occupied = new Set(s.positionAssignments?.filter((a) => a.participantId).map((a) => a.drawPosition));
      return (s.matchUps ?? []).filter(
        (m) =>
          !m.winningSide &&
          (!m.matchUpStatus || m.matchUpStatus === TO_BE_PLAYED) &&
          m.drawPositions?.filter((p) => occupied.has(p)).length === 2,
      );
    });
}

function checked() {
  const stored = Object.values(getTournamentRecords())[0] as Tournament;
  expect(drawInvariants(stored)).toEqual([]);
  return stored;
}

// Execute each walk in full. Refusals, early stops and a successful empty playoff placement must
// fail independently of the invariant checks.
it.each(walks)('checks stored arrivals in %s %i/%i, %s', (drawType, drawSize, participantsCount, order, expected) => {
  const groups = drawType === ROUND_ROBIN_WITH_PLAYOFF;
  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize, participantsCount, ...(groups ? { structureOptions } : {}) }],
    nonRandom: 400101,
    setState: true,
  });
  expect(result.success).toBe(true);
  let stored = checked();
  let placed = false;
  for (let i = 0; i < expected; i++) {
    const options = ready(stored);
    if (order === 'depth') options.sort((a, b) => (b.roundNumber ?? 0) - (a.roundNumber ?? 0));
    const next = order === 'rev' ? options.at(-1) : options[0];
    if (!next && groups && !placed) {
      const structures = stored.events![0].drawDefinitions![0].structures!;
      const structureId = structures.find((s) => s.structureType === CONTAINER)!.structureId;
      const placement = engine.automatedPlayoffPositioning({ drawId, structureId, random: () => 0.314159 });
      stored = checked();
      expect(placement.success).toBe(true);
      expect(ready(stored)).not.toHaveLength(0);
      placed = true;
    } else {
      expect(next).toBeDefined();
      const status = engine.setMatchUpStatus({
        drawId,
        matchUpId: next!.matchUpId,
        outcome: { winningSide: order === 'rev' ? 2 : 1 },
      });
      stored = checked();
      expect(status.success).toBe(true);
    }
  }
  expect(placed).toBe(groups);
  expect(ready(stored)).toHaveLength(0);
});
