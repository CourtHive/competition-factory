import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants and types
import type { MatchUp, Structure } from '@Types/tournamentTypes';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

export const drawId = 'undo-result';
export const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

export function draw() {
  return defined(storedRecord().events?.[0]?.drawDefinitions?.[0], 'stored draw');
}

export function stored(matchUpId: string) {
  function matches(structure: Structure): MatchUp[] {
    return [
      ...(matchUpsOf(structure) ?? []).flatMap((m) => [m, ...(m.tieMatchUps ?? [])]),
      ...(structuresOf(structure) ?? []).flatMap(matches),
    ];
  }
  return defined(
    draw()
      .structures?.flatMap(matches)
      .find((m) => m.matchUpId === matchUpId),
    matchUpId,
  );
}

/** Keep the stored state of every seat and every result the draw directed. */
export function snapshot() {
  function result(match: MatchUp) {
    const {
      matchUpId,
      matchUpStatus,
      winningSide,
      sideExitProvenance,
      matchUpStatusCode,
      sideStatusCodes,
      drawPositions,
    } = match;
    return {
      matchUpId,
      matchUpStatus,
      winningSide,
      sideExitProvenance,
      matchUpStatusCode,
      sideStatusCodes,
      drawPositions,
    };
  }
  function contents(structure: Structure): object {
    return {
      id: structure.structureId,
      assignments: positionAssignmentsOf(structure)?.map(({ drawPosition, participantId, bye, qualifier }) => ({
        drawPosition,
        participantId,
        bye,
        qualifier,
      })),
      results: matchUpsOf(structure)?.flatMap((m) => [result(m), ...(m.tieMatchUps ?? []).map(result)]),
      groups: structuresOf(structure)?.map(contents),
    };
  }
  return { record: structuredClone(draw().structures?.map(contents)) };
}

export function attemptClear(matchUpId: string, propagateExitStatus = false) {
  const before = structuredClone(storedRecord());
  const result = engine.setMatchUpStatus({ matchUpId, drawId, outcome: structuredClone(clear), propagateExitStatus });
  if (result.error) expect(storedRecord(), 'refused clear').toStrictEqual(before);
  return result;
}
