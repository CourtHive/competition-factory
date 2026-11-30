import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { isDeepStrictEqual } from 'node:util';
import { expect } from 'vitest';
import type { MatchUp, Tournament } from '@Types/tournamentTypes';

/** Locate an existing stored receipt through the sporting side exposed by the public read. */
export function storedReceiptKey(tournamentRecord: Tournament, receiver: MatchUp, sideNumber: number): string {
  const event = tournamentRecord.events![0];
  const drawDefinition = event.drawDefinitions![0];
  const { matchUps } = allDrawMatchUps({ tournamentRecord, drawDefinition, event, inContext: true });
  const matchUp = matchUps?.find((candidate) => candidate.matchUpId === receiver.matchUpId);
  const projected = matchUp?.sideExitProvenance?.[sideNumber];
  expect(projected).toBeDefined();
  const keys = Object.entries(receiver.sideExitProvenance ?? {})
    .filter(([, value]) => isDeepStrictEqual(value, projected))
    .map(([key]) => key);
  expect(keys).toHaveLength(1);
  expect(JSON.parse(keys[0])[0]).toMatch(/^(winner|loser)$/);
  return keys[0];
}

/** The test's declared incoming edge, independently checked against the draw's public topology. */
export function fixtureFeederKey(
  tournamentRecord: Tournament,
  receiver: MatchUp,
  kind: 'winner' | 'loser',
  structureName: string,
  roundNumber: number,
  roundPosition: number,
) {
  const event = tournamentRecord.events![0];
  const drawDefinition = event.drawDefinitions![0];
  const { matchUps } = allDrawMatchUps({ tournamentRecord, drawDefinition, event, inContext: true });
  const feeder = matchUps?.find(
    (m) =>
      !m.collectionId &&
      m.structureName === structureName &&
      m.roundNumber === roundNumber &&
      m.roundPosition === roundPosition,
  );
  expect(feeder?.[kind === 'winner' ? 'winnerMatchUpId' : 'loserMatchUpId']).toBe(receiver.matchUpId);
  return JSON.stringify([kind, feeder!.structureId, feeder!.matchUpId]);
}
