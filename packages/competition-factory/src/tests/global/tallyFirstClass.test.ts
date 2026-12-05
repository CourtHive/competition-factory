import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';

import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { findExtension } from '@Helpers/extensions/findExtension';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { TALLY } from '@Constants/extensionConstants';
import { SINGLES } from '@Constants/eventConstants';
import type { TallyResult } from '@Types/tournamentTypes';

function buildCompletedRRTournament() {
  const drawProfiles = [
    {
      drawSize: 4,
      drawType: ROUND_ROBIN,
      eventType: SINGLES,
      outcomes: [
        { drawPositions: [1, 2], scoreString: '6-3 6-3', winningSide: 1 },
        { drawPositions: [1, 3], scoreString: '6-3 6-3', winningSide: 1 },
        { drawPositions: [1, 4], scoreString: '6-3 6-3', winningSide: 1 },
        { drawPositions: [2, 3], scoreString: '6-3 6-3', winningSide: 1 },
        { drawPositions: [2, 4], scoreString: '6-3 6-3', winningSide: 1 },
        { drawPositions: [3, 4], scoreString: '6-3 6-3', winningSide: 1 },
      ],
    },
  ];

  const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles });
  tournamentEngine.setState(tournamentRecord);

  const drawId = defined(defined(tournamentRecord.events, 'events')[0].drawDefinitions, 'drawDefinitions')[0].drawId;
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });

  // RR draws nest the group structures under a CONTAINER top-level structure.
  const containerStructure = drawDefinition.structures[0];
  const groupStructure = containerStructure.structures[0];
  const { positionAssignments } = tournamentEngine.getPositionAssignments({
    drawId,
    structureId: groupStructure.structureId,
  });

  return { drawId, positionAssignments };
}

describe('NATIVE mode — tally', () => {
  it('writes tally as a first-class attribute and leaves no legacy extension', () => {
    const { positionAssignments } = buildCompletedRRTournament();
    const tallied = positionAssignments.filter((pa: any) => pa.tally);
    expect(tallied.length).toBeGreaterThan(0);

    for (const assignment of tallied) {
      expect(assignment.tally).toEqual(expect.any(Object));
      expect(typeof assignment.tally.matchUpsWon).toEqual('number');
      const { extension } = findExtension<TallyResult>({ element: assignment, name: TALLY });
      expect(extension).toBeUndefined();
    }
  });
});

describe('stored round-robin tallies', () => {
  it.each(['native', 'bridge', 'legacy'])('reads the finishing order from a %s assignment', (shape) => {
    const { positionAssignments } = buildCompletedRRTournament();
    const collected = positionAssignments
      .map((assignment: any) => {
        const { tally: storedTally, ...fields } = assignment;
        const element = {
          ...fields,
          ...(shape === 'legacy' ? {} : { tally: storedTally }),
          ...(shape === 'native' ? {} : { extensions: [{ name: TALLY, value: storedTally }] }),
        };
        const tally = firstClassOrExtension({ element, attribute: 'tally', name: TALLY });
        return tally
          ? {
              participantId: assignment.participantId,
              drawPosition: assignment.drawPosition,
              groupOrder: tally.groupOrder,
              matchUpsLost: tally.matchUpsLost,
              matchUpsWon: tally.matchUpsWon,
            }
          : null;
      })
      .filter(Boolean);

    expect(collected.length).toEqual(4);
    // With deterministic outcomes, drawPosition 1 wins all 3, drawPosition 4
    // loses all 3 — same finishing order regardless of write mode.
    const byDrawPosition = Object.fromEntries(collected.map((row: any) => [row.drawPosition, row]));
    expect(byDrawPosition[1].matchUpsWon).toEqual(3);
    expect(byDrawPosition[1].matchUpsLost).toEqual(0);
    expect(byDrawPosition[4].matchUpsWon).toEqual(0);
    expect(byDrawPosition[4].matchUpsLost).toEqual(3);
  });
});

// NOTE: engine-level setSubOrder() in a non-tied bracket would immediately be
// cleared by the downstream updateAssignmentParticipantResults pass (it removes
// SUB_ORDER when a participantResult has no `ties`). The routing through
// setFirstClassOrExtension is covered transitively by:
//   - Phase 0's schemaWriteMode.test.ts (helper routing)
//   - The existing roundRobinTally.test.ts (engine setSubOrder in a tied scenario)
// so no additional setSubOrder tests are required at this layer.
