import { withPreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import { sortedJson, storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  DEAD_RUBBER,
  DEFAULTED,
  WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  SINGLE_ELIMINATION,
  ROUND_ROBIN,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A call that submits status reasons (`outcome.sideStatusCodes`, `outcome.matchUpStatusCode`) is planned wherever the
 * rest of the call is: the reasons are written with the call's own result (`plansSubmittedReasons`).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedSubmittedReasons.json`): the same stored record, the same return and the same ordered notices. The
 * one-player rematch is checked against a fresh draw without reasons. The other expectations use the old writer on a copy of
 * the record; that reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The
 * planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    plansSubmittedReasons: (...args: any[]) => !planner.withheld && actual.plansSubmittedReasons(...args),
  };
});

// counts the calls read off the old writer's run on a copy
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    const recording = actual.recordWholeCall(...args);
    if (recording) planner.recordings += 1;
    return recording;
  };
  return { ...actual, recordWholeCall };
});

afterEach(() => {
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'submitted-reasons';
const counts = { planned: 0, linked: 0 };
const saved = savedExpectations<{ recordings?: number }>('plannedSubmittedReasons');

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${sortedJson(payload)}`)),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    // stored key order is not compared
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
    graph: storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the ordered notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide }).outcome;

// [label, outcome, submits a side's reason with an exit]
const OUTCOMES: [string, (winningSide: number) => any, boolean][] = [
  [
    'a WALKOVER with the exiting side’s reason',
    (winningSide) => ({ matchUpStatus: WALKOVER, winningSide, sideStatusCodes: { [3 - winningSide]: 'W1' } }),
    true,
  ],
  [
    'a DEFAULTED with the exiting side’s reason',
    (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide, sideStatusCodes: { [3 - winningSide]: 'D1' } }),
    true,
  ],
  [
    'a RETIRED with the exiting side’s reason',
    (winningSide) => ({ ...retired(winningSide), sideStatusCodes: { [3 - winningSide]: 'R1' } }),
    true,
  ],
  [
    'a DOUBLE_WALKOVER with both sides’ reasons',
    () => ({ matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'W1', 2: 'W2' } }),
    true,
  ],
  [
    'a scored result with a matchUp reason',
    (winningSide) => ({ ...scored(winningSide), matchUpStatusCode: 'X' }),
    false,
  ],
  ['TO_BE_PLAYED with a matchUp reason', () => ({ matchUpStatus: TO_BE_PLAYED, matchUpStatusCode: 'X' }), false],
];

const ready = () =>
  (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).find(
    (matchUp: any) =>
      !matchUp.winningSide &&
      matchUp.matchUpStatus === TO_BE_PLAYED &&
      matchUp.sides?.filter((side: any) => side.participantId).length === 2,
  );

function rematch() {
  const structures = storedRecord().events![0].drawDefinitions![0].structures!;
  const decider = structures.find((structure) => structure.structureName === 'Decider')!;
  const match = matchUpsOf(decider)![0];
  expect(match.matchUpStatus).toBe(DEAD_RUBBER);
  expect(match.drawPositions).toStrictEqual([1, 2]);
  if (!('positionAssignments' in decider)) throw Error('expected rematch positions');
  const seats = decider.positionAssignments!;
  expect(seats.filter((s) => s.participantId)).toHaveLength(1);
  for (const seat of seats) expect(seat).not.toHaveProperty('bye');
  return { match, seats };
}

// Replay only standing scores. Side reasons on a double exit cannot
// supply a second finalist or turn the empty place into a BYE.
function freshRematch(prior: number, propagateExitStatus?: boolean, matchUpFormat?: string) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  for (let i = 0; i < prior; i++) {
    expect(
      tournamentEngine.setMatchUpStatus({ drawId, matchUpId: ready().matchUpId, outcome: scored(1) }).success,
    ).toBe(true);
  }
  const source = ready();
  expect(source.structureName).toBe('Backdraw');
  expect(source.roundNumber).toBe(4);
  const played = play(
    tournamentEngine.getTournament().tournamentRecord,
    {
      drawId,
      matchUpId: source.matchUpId,
      propagateExitStatus,
      matchUpFormat,
      outcome: { matchUpStatus: DOUBLE_WALKOVER },
    },
    false,
  );
  expect(played.result.success).toBe(true);
  return rematch();
}

// with and without exit propagation, and with a format submitted beside the reasons
const VARIANTS: [true | undefined, string | undefined][] = [
  [undefined, undefined],
  [true, undefined],
  [true, 'SET1-S:4/TB7'],
];

describe.each([
  [SINGLE_ELIMINATION, 8],
  [ROUND_ROBIN, 8],
  [FIRST_MATCH_LOSER_CONSOLATION, 16],
  [FEED_IN_CHAMPIONSHIP, 16],
  [COMPASS, 16],
  [DOUBLE_ELIMINATION, 8],
])('%s of %s', (drawType, drawSize) => {
  it('a call that submits reasons agrees with its saved draw, return and notices', () => {
    setClock('2026-10-25T00:00:00.000Z');
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawSize, drawId }],
      nonRandom: 400101,
      setState: true,
    });
    let guard = 0;
    while (guard++ < 14) {
      const source = ready();
      if (!source) break;
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      const linked = !!source.loserMatchUpId;
      for (const [at, [label, outcome, exitWithSideReason]] of OUTCOMES.entries())
        for (const [variant, [propagateExitStatus, matchUpFormat]] of VARIANTS.entries()) {
          const params = {
            outcome: outcome(1 + (guard % 2)),
            matchUpId: source.matchUpId,
            propagateExitStatus,
            matchUpFormat,
            drawId,
          };
          const context = `${label} round ${source.roundNumber} propagateExitStatus ${propagateExitStatus} format ${matchUpFormat}`;
          const lone =
            source.structureName === 'Backdraw' &&
            source.roundNumber === 4 &&
            params.outcome.matchUpStatus === DOUBLE_WALKOVER;
          const standing = lone && freshRematch(guard - 1, propagateExitStatus, matchUpFormat);
          const expected = saved.expectation(
            `${drawType} ${drawSize} ready ${guard} outcome ${at} variant ${variant}`,
            () => {
              const read = lone
                ? play(prepared, params, false)
                : withPreviousExitWriter(() => play(prepared, params, true));
              if (lone) expect(rematch()).toStrictEqual(standing);
              return { observed: observed(read), facts: { recordings: read.recordings } };
            },
          );
          expect(expected, context).toBeDefined();
          const own = play(prepared, params, false);
          if (lone) {
            expect(own.recordings).toBe(0);
            expect(rematch()).toStrictEqual(standing);
          }
          expect(saved.differing(expected!, observed(own)), context).toEqual([]);
          if (own.result.error || !expected!.facts.recordings) continue;
          // Check the saved return, record and notices above even when a side's reason travels across a link.
          if (exitWithSideReason && linked) {
            expect(own.recordings, context).toEqual(0);
            counts.linked += 1;
          } else if (!own.recordings) counts.planned += 1;
        }
      expect(tournamentEngine.setState(prepared).success).toEqual(true);
      const result = tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId: source.matchUpId, drawId });
      expect(result.success).toEqual(true);
    }
  });
});

it.each([1, 2])('keys a carried reason to the landing side when side %i wins', (winningSide) => {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  const source = ready();
  const exitingSide = 3 - winningSide;
  const participantId = source.sides.find((side: HydratedSide) => side.sideNumber === exitingSide).participantId;
  expect(participantId).toBeTruthy();
  expect(source.loserMatchUpId).toBeTruthy();
  const params = {
    drawId,
    matchUpId: source.matchUpId,
    propagateExitStatus: true,
    outcome: { matchUpStatus: DEFAULTED, winningSide, sideStatusCodes: { [exitingSide]: 'D1' } },
  };
  const played = play(tournamentEngine.getTournament().tournamentRecord, params, false);
  expect(played.result.success).toBe(true);
  expect(played.recordings).toBe(0);
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const target = matchUps?.find((match: HydratedMatchUp) => match.matchUpId === source.loserMatchUpId);
  const arrived = target?.sides?.find((side: HydratedSide) => side.participantId === participantId);
  expect([1, 2]).toContain(arrived?.sideNumber);
  const structures = storedRecord().events![0].drawDefinitions![0].structures!;
  const stored = structures.flatMap((structure) => matchUpsOf(structure) ?? []);
  expect(stored.find((match) => match.matchUpId === source.matchUpId)?.sideStatusCodes).toStrictEqual({
    [exitingSide]: 'D1',
  });
  expect(stored.find((match) => match.matchUpId === source.loserMatchUpId)?.sideStatusCodes).toStrictEqual({
    [arrived!.sideNumber!]: 'D1',
  });
});

it('leaves the Decider empty when a double exit with reasons still has an open Backdraw', () => {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  for (let i = 0; i < 6; i++) {
    const matchUpId = ready().matchUpId;
    expect(tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId, drawId }).success).toBe(true);
  }
  const source = ready();
  expect(source.roundNumber).toBe(3);
  const sideStatusCodes = { 1: 'W1', 2: 'W2' };
  const played = play(
    tournamentEngine.getTournament().tournamentRecord,
    {
      drawId,
      matchUpId: source.matchUpId,
      outcome: { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes },
    },
    false,
  );
  expect(played.result.success).toBe(true);
  expect(played.recordings).toBe(0);
  const structures = storedRecord().events![0].drawDefinitions![0].structures!;
  const main = matchUpsOf(structures.find((structure) => structure.structureName === 'Main')!)!;
  expect(main.find((match) => match.matchUpId === source.matchUpId)?.sideStatusCodes).toStrictEqual(sideStatusCodes);
  const final = main.find((match) => match.roundNumber === 4)!;
  expect(final.matchUpStatus).toBe(WALKOVER);
  expect(final.drawPositions?.filter(Boolean)).toEqual([]);
  expect(final).not.toHaveProperty('sideStatusCodes');
  const decider = structures.find((structure) => structure.structureName === 'Decider')!;
  expect(matchUpsOf(decider)![0].matchUpStatus).toBe(TO_BE_PLAYED);
  expect('positionAssignments' in decider && decider.positionAssignments).toStrictEqual([
    { drawPosition: 1 },
    { drawPosition: 2 },
  ]);
});

it('plans submitted reasons with and without a loser link', () => {
  saved.close();
  expect(counts.planned).toBeGreaterThan(250);
  expect(counts.linked).toBeGreaterThan(50);
});
