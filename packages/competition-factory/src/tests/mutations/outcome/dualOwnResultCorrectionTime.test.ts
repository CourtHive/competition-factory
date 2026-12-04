import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A result entered on a TEAM dual itself keeps its `scoredTime` through a correction, as any result does. A dual
 * COMPLETED with a winner while no line is scored holds a result entered on the dual (its lines' tally gives no winner
 * without a scored line), so correcting it to an exit with the same winner keeps the time it was entered, not the
 * time of the correction. Found by replaying recorded calls.
 */

const drawId = 'd';
const day = '2026-12-04';
const at = (clock: string) => `${day}T${clock}:00.000Z`;

afterEach(() => setClock());

function storedDual(matchUpId: string): MatchUp {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return drawDefinition.structures.flatMap((s) => s.matchUps ?? []).find((m) => m.matchUpId === matchUpId)!;
}

function setup(lineUps: boolean) {
  setClock(at('08:00'));
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }],
    startDate: day,
    endDate: day,
    setState: true,
    nonRandom: 1,
  });
  if (lineUps)
    expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  return tournamentEngine
    .allDrawMatchUps({ drawId })
    .matchUps.find((m) => m.matchUpType === TEAM && m.roundNumber === 1)!.matchUpId;
}

function write(clock: string, matchUpId: string, outcome: { matchUpStatus: string; winningSide: number }) {
  setClock(at(clock));
  const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
  expect(result.success).toBe(true);
  const dual = storedDual(matchUpId);
  expect(dual).toMatchObject(outcome);
  expect(dual.tieMatchUps?.some((line) => line.winningSide || line.score?.scoreStringSide1)).toBe(false);
  return dual.schedule?.scoredTime;
}

const cases: [string, string, number, string, number][] = [
  ['A: COMPLETED 1 corrected to DEFAULTED 1', COMPLETED, 1, DEFAULTED, 1],
  ['B: COMPLETED 1 corrected to RETIRED 1', COMPLETED, 1, RETIRED, 1],
  ['COMPLETED 1 corrected to WALKOVER 1', COMPLETED, 1, WALKOVER, 1],
  ['C: DEFAULTED 1 corrected to RETIRED 1', DEFAULTED, 1, RETIRED, 1],
  ['D: COMPLETED 1 corrected to COMPLETED 2', COMPLETED, 1, COMPLETED, 2],
];

const runs = [false, true].flatMap((lineUps) =>
  cases.map(([name, ...rest]) => [`${name}, line-ups ${lineUps ? 'attached' : 'absent'}`, ...rest, lineUps] as const),
);

it.each(runs)('%s: keeps the time the result was entered on a dual with no line played', (...run) => {
  const [, firstStatus, firstSide, correctedStatus, correctedSide, lineUps] = run;
  const matchUpId = setup(lineUps);
  expect(write('09:00', matchUpId, { matchUpStatus: firstStatus, winningSide: firstSide })).toBe(at('09:00'));
  expect(write('10:00', matchUpId, { matchUpStatus: correctedStatus, winningSide: correctedSide })).toBe(at('09:00'));
});
