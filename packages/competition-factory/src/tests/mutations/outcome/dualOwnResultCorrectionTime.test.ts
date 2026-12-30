import { previouslyDeclaredWinner, expectTeamWinnerRefused } from '@Tests/testHarness/outcome/manualTeamWinner';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';
import { setClock } from '@Tools/clock';

// constants and types
import { COMPLETED, DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A correction of a result held on a TEAM dual never replaces its `scoredTime`, as any result's correction does not.
 * A dual COMPLETED with a winner holds a result whether its lines are scored or not, so correcting it on the dual to
 * an exit with the same winner keeps its time, not the time of the correction. Found by replaying recorded calls.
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

function write(clock: string, matchUpId: string, outcome: { matchUpStatus?: string; winningSide: number }) {
  setClock(at(clock));
  const submit = outcome.matchUpStatus === COMPLETED ? previouslyDeclaredWinner : tournamentEngine.setMatchUpStatus;
  const result = submit({ drawId, matchUpId, outcome });
  expect(result.success).toBe(true);
  return result;
}

function dualTime(matchUpId: string, outcome: { matchUpStatus: string; winningSide: number }, linesScored: number) {
  const dual = storedDual(matchUpId);
  expect(dual).toMatchObject(outcome);
  expect(dual.tieMatchUps?.filter((line) => line.winningSide)).toHaveLength(linesScored);
  return dual.schedule?.scoredTime;
}

function writeDual(
  clock: string,
  matchUpId: string,
  outcome: { matchUpStatus: string; winningSide: number },
  lines = 0,
) {
  write(clock, matchUpId, outcome);
  return dualTime(matchUpId, outcome, lines);
}

const lineIds = (matchUpId: string) => storedDual(matchUpId).tieMatchUps!.map((line) => line.matchUpId);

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
  expect(writeDual('09:00', matchUpId, { matchUpStatus: firstStatus, winningSide: firstSide })).toBe(at('09:00'));
  expect(writeDual('10:00', matchUpId, { matchUpStatus: correctedStatus, winningSide: correctedSide })).toBe(
    at('09:00'),
  );
});

// A line is scored only with line-ups attached: without them its score is refused (ERR_MISSING_ASSIGNMENTS), so the
// cases below with a line scored exist only with line-ups.
const exits = [DEFAULTED, RETIRED, WALKOVER];

it.each(exits)('a refused winner leaves the time of a line intact before a %s', (exit) => {
  const matchUpId = setup(true);
  write('09:00', lineIds(matchUpId)[0], { winningSide: 1 });
  setClock(at('10:00'));
  expectTeamWinnerRefused({ drawId, matchUpId, outcome: { matchUpStatus: COMPLETED, winningSide: 1 } });
  expect(storedDual(matchUpId).schedule?.scoredTime).toBe(at('09:00'));
  // This exit is the first team decision.
  expect(writeDual('11:00', matchUpId, { matchUpStatus: exit, winningSide: 1 }, 1)).toBe(at('11:00'));
});

it.each(exits)('a declared team winner with one line played keeps its time when corrected to %s', (exit) => {
  const matchUpId = setup(true);
  write('09:00', lineIds(matchUpId)[0], { winningSide: 1 });
  // Import the decision with its original score time. A new manual decision
  // entered later would take the time of that call instead.
  expect(writeDual('09:00', matchUpId, { matchUpStatus: COMPLETED, winningSide: 1 }, 1)).toBe(at('09:00'));
  expect(storedDual(matchUpId).disableAutoCalc).toBeFalsy();
  expect(writeDual('11:00', matchUpId, { matchUpStatus: exit, winningSide: 1 }, 1)).toBe(at('09:00'));
});

it.each(exits)('a dual its lines decided keeps its last line time when corrected to %s 1', (exit) => {
  const matchUpId = setup(true);
  const [first, second] = lineIds(matchUpId);
  write('09:00', first, { winningSide: 1 });
  write('10:00', second, { winningSide: 1 });
  expect(dualTime(matchUpId, { matchUpStatus: COMPLETED, winningSide: 1 }, 2)).toBe(at('10:00'));
  expect(writeDual('11:00', matchUpId, { matchUpStatus: exit, winningSide: 1 }, 2)).toBe(at('10:00'));
});

it('the line of a dual with no line-ups is refused, so a scored line needs line-ups', () => {
  const matchUpId = setup(false);
  setClock(at('09:00'));
  const result = tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId: lineIds(matchUpId)[0],
    outcome: { winningSide: 1 },
  });
  expect(result.error?.code).toBe(MISSING_ASSIGNMENTS.code);
});

it.each(exits)('keeps the time of a later manual decision when corrected to %s', (exit) => {
  const matchUpId = setup(true);
  write('09:00', lineIds(matchUpId)[0], { winningSide: 1 });
  setClock(at('10:00'));
  const outcome = { matchUpStatus: COMPLETED, winningSide: 1 };
  expect(tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome, disableAutoCalc: true }).success).toBe(true);
  expect(dualTime(matchUpId, outcome, 1)).toBe(at('10:00'));
  expect(writeDual('11:00', matchUpId, { matchUpStatus: exit, winningSide: 1 }, 1)).toBe(at('10:00'));
  expect(storedDual(matchUpId).tieMatchUps?.[0].schedule?.scoredTime).toBe(at('09:00'));
});
