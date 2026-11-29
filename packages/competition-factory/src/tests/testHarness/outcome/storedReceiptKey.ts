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
