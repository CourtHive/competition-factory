import { sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_WALKOVER, TO_BE_PLAYED, DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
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
 * expectation was taken from the same call with the planner withheld, so read off the old writer's run on a copy of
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
const counts = { planned: 0, walled: 0 };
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
  it('a call that submits reasons is planned as the recorded call writes it', () => {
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
          // the reference run, played only when the expectations are saved: the planner withheld, so the call is
          // read off the old writer's run on a copy of the record
          const expected = saved.expectation(
            `${drawType} ${drawSize} ready ${guard} outcome ${at} variant ${variant}`,
            () => {
              const read = play(prepared, params, true);
              return { observed: observed(read), facts: { recordings: read.recordings } };
            },
          );
          expect(expected, context).toBeDefined();
          const own = play(prepared, params, false);
          expect(saved.differing(expected!, observed(own)), context).toEqual([]);
          if (own.result.error || !expected!.facts.recordings) continue;
          // CONTROL: a side's reason submitted with an exit where a loser link leaves the matchUp is still recorded
          if (exitWithSideReason && linked) {
            expect(own.recordings, context).toEqual(1);
            counts.walled += 1;
          } else if (!own.recordings) counts.planned += 1;
        }
      expect(tournamentEngine.setState(prepared).success).toEqual(true);
      const result = tournamentEngine.setMatchUpStatus({ outcome: scored(1), matchUpId: source.matchUpId, drawId });
      expect(result.success).toEqual(true);
    }
  });
});

it('reaches the planned shape and the control', () => {
  saved.close();
  expect(counts.planned).toBeGreaterThan(250);
  expect(counts.walled).toBeGreaterThan(50);
});
