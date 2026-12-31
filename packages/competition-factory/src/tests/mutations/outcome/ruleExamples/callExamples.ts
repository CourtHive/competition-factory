import { captureNotices } from '../../notifications/noticeConformance/harness';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect } from 'vitest';

/**
 * Shared steps for the examples in this folder. Every example builds its draw and enters its results through public
 * engine calls. Nothing here asks what kind of draw it was given: a matchUp is found by the name of its structure, its
 * round and its position, and a draw is described by what each matchUp holds.
 */

export const DRAW_ID = 'example-draw';

type Where = { structureName?: string; roundNumber: number; roundPosition: number; drawId?: string };

/** a draw with fixed ids, loaded into the engine; the same profile and seed always give the same draw */
export function newDraw(drawProfile: Record<string, unknown> = {}, more: Record<string, unknown> = {}) {
  tournamentEngine.reset();
  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawId: DRAW_ID, ...drawProfile }],
    setState: true,
    nonRandom: 7,
    ...more,
  });
  expect(generated.error).toBeUndefined();
  return generated as { tournamentRecord: any };
}

/** the stored record, as a copy */
export const record = (tournamentId?: string): any =>
  tournamentEngine.getTournament(tournamentId ? { tournamentId } : undefined).tournamentRecord;

export const matchUps = (drawId = DRAW_ID): any[] =>
  tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];

/** one matchUp of the draw, with its lines when it is a team matchUp */
export function matchUpAt({ structureName, roundNumber, roundPosition, drawId = DRAW_ID }: Where): any {
  const found = matchUps(drawId).find(
    (matchUp) =>
      matchUp.roundNumber === roundNumber &&
      matchUp.roundPosition === roundPosition &&
      (structureName
        ? matchUp.structureName === structureName
        : matchUp.structureName === matchUps(drawId)[0].structureName),
  );
  expect(
    found,
    `no matchUp at ${structureName ?? 'the first structure'} ${roundNumber}/${roundPosition}`,
  ).toBeDefined();
  return found;
}

/** the matchUp as the record stores it (a line of a team matchUp is found beneath it) */
export function storedAt(where: Where): any {
  const { matchUpId } = matchUpAt(where);
  const all = (record().events ?? []).flatMap((event: any) =>
    (event.drawDefinitions ?? []).flatMap((draw: any) =>
      (draw.structures ?? []).flatMap((structure: any) => [
        ...(structure.matchUps ?? []),
        ...(structure.structures ?? []).flatMap((group: any) => group.matchUps ?? []),
      ]),
    ),
  );
  return all
    .flatMap((matchUp: any) => [matchUp, ...(matchUp.tieMatchUps ?? [])])
    .find((matchUp: any) => matchUp.matchUpId === matchUpId);
}

/** two sets of 6-2 for the winning side */
export const played = (winningSide: 1 | 2) => ({
  score: {
    sets: [1, 2].map((setNumber) => ({
      side1Score: winningSide === 1 ? 6 : 2,
      side2Score: winningSide === 1 ? 2 : 6,
      setNumber,
      winningSide,
    })),
  },
  matchUpStatus: 'COMPLETED' as const,
  winningSide,
});

/** enter a result at a place in the draw and require that it is accepted */
export function enter(where: Where, outcome: Record<string, unknown>, more: Record<string, unknown> = {}) {
  const drawId = where.drawId ?? DRAW_ID;
  const { matchUpId } = matchUpAt(where);
  const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome, ...more });
  expect(result.success, JSON.stringify(result.error ?? result)).toBe(true);
  return result;
}

/**
 * A refused call: it answers with the expected error, it queues no notice, and every loaded record reads exactly as it
 * did before the call.
 */
export function expectRefused(call: () => any, error: unknown, tournamentIds: (string | undefined)[] = [undefined]) {
  const before = tournamentIds.map((tournamentId) => record(tournamentId));
  let result: any;
  const notices = captureNotices(() => {
    result = call();
  });
  expect(result?.error, JSON.stringify(result)).toEqual(error);
  expect(result?.success).toBeUndefined();
  expect(notices).toEqual([]);
  expect(tournamentIds.map((tournamentId) => record(tournamentId))).toStrictEqual(before);
  return result;
}

/**
 * What a draw holds, matchUp by matchUp: where it is, its status, its winner, its score, and who sits on each side
 * (named by the draw position they hold in their own structure, never by an id). Two draws that hold the same results
 * give the same description.
 */
export function standing(drawId = DRAW_ID) {
  const kept = new Map<string, any>(
    matchUps(drawId).map((matchUp) => [matchUp.matchUpId, storedAt({ ...matchUp, drawId })]),
  );
  return matchUps(drawId)
    .map((matchUp) => ({
      place: `${matchUp.structureName} ${matchUp.roundNumber}/${matchUp.roundPosition}`,
      matchUpStatus: matchUp.matchUpStatus,
      winningSide: matchUp.winningSide,
      score: matchUp.score,
      storesAScore: 'score' in kept.get(matchUp.matchUpId),
      sides: (matchUp.sides ?? []).map((side: any) => ({
        sideNumber: side.sideNumber,
        participantName: side.participant?.participantName,
        drawPosition: side.drawPosition,
        bye: side.bye,
      })),
    }))
    .sort((a, b) => a.place.localeCompare(b.place));
}

/** the description of a new draw, built from the same profile, that holds only the results given */
export function standingOfNewDraw(
  drawProfile: Record<string, unknown>,
  results: [Where, Record<string, unknown>, Record<string, unknown>?][],
) {
  newDraw(drawProfile);
  for (const [where, outcome, more] of results) enter(where, outcome, more);
  return standing();
}

/** what a call sends to take a result away again */
export const cleared = { matchUpStatus: 'TO_BE_PLAYED', score: { scoreStringSide1: '', scoreStringSide2: '' } };

/** a structure of the draw, by its name */
export function structureNamed(structureName: string, drawId = DRAW_ID): any {
  const found = tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.find((structure: any) => structure.structureName === structureName);
  expect(found, `no structure named ${structureName}`).toBeDefined();
  return found;
}

/** give every team of the draw a line-up, so that its lines have players */
export function attachLineUps(drawId = DRAW_ID) {
  const generated = tournamentEngine.generateLineUps({ drawId, useDefaultEventRanking: true });
  expect(generated.error).toBeUndefined();
  const { lineUps, participantsToAdd } = generated;
  const attached = tournamentEngine.attachGeneratedLineUps({ drawId, lineUps, participantsToAdd });
  expect(attached.error).toBeUndefined();
}
