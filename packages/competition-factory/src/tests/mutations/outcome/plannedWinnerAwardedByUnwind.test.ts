import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  DOUBLE_ELIMINATION,
  SINGLE_ELIMINATION,
  CURTIS_CONSOLATION,
  OLYMPIC,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * Two double exits met in the next matchUp, which became a double exit of its own, and one of them is given a winner.
 *
 * What the corrected double exit sent on is taken back, the other's exit is left waiting in the next matchUp, and the
 * winner is awarded it as they arrive (`dissolvedConvergence`). The waiting exit may also be one a BYE sent on into that
 * matchUp (`pendingProducedArrival`). Each call is played planned from a prepared record and compared with a saved
 * expectation (`saved/plannedWinnerAwardedByUnwind.json`): the same stored record, the same return and the same notices
 * on each topic. The expectation was taken from the same call with those plans withheld, so read off the old writer's
 * run on a copy of the record; that reference run is played only when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/dissolvedConvergence', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    dissolvedConvergence: (...args: any[]) => (planner.withheld ? undefined : actual.dissolvedConvergence(...args)),
  };
});

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    awardedArrival: (...args: any[]) => !planner.withheld && actual.awardedArrival(...args),
    pendingProducedArrival: (...args: any[]) => (planner.withheld ? undefined : actual.pendingProducedArrival(...args)),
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

const drawId = 'winner-awarded-by-unwind';
const saved = savedExpectations('plannedWinnerAwardedByUnwind');

afterAll(() => saved.close());

function play(prepared: any, params: any, withheld: boolean) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, JSON.stringify(payloads)]),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  return {
    record: sortedJson(tournamentEngine.getTournament().tournamentRecord),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

const matchUpAt = (structureName: string, roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    );

// notices are compared by value within each topic. Not compared: the order the two writers deliver them in,
// the write that announces them (`context`), and which changed structure a draw's notice names first
const byTopicAndValue = (notices: [string, string][]) =>
  notices
    .flatMap(([topic, json]) =>
      (JSON.parse(json) as any[]).map(({ context, structureId, ...item }) => {
        const named = topic === topicConstants.MODIFY_DRAW_DEFINITION ? {} : { structureId };
        return `${topic} ${sortedJson({ ...item, ...named })}`;
      }),
    )
    .sort();

type Draw = { drawType: string; drawSize: number; participantsCount?: number; policy: boolean };

function generate({ policy, ...drawProfile }: Draw) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: policy } },
    drawProfiles: [{ ...drawProfile, drawId }],
    nonRandom: 400101,
    setState: true,
  });
}

/** a run as it is compared: the return with its stack shape, the stored record, the notices by topic and value */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack },
  record: run.record,
  notices: byTopicAndValue(run.notices),
});

/** the call planned, compared with the saved expectation `scenario`: the same record, return and notices */
function compare(params: any, label: string, scenario: string) {
  const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  // the reference run, played only when the expectations are saved: the plans withheld, so the call is read off the
  // old writer's run on a copy of the record
  const expected = saved.expectation(scenario, () => {
    const read = withoutWinnerArrivals(() => play(prepared, params, true));
    expect(read.recordings, label).toEqual(1);
    return { observed: observed(read), facts: {} };
  });
  expect(expected, label).toBeDefined();
  const own = play(prepared, params, false);
  expect(saved.differing(expected!, observed(own)), label).toEqual([]);
  expect(own.result.success, label).toEqual(true);
  expect(own.recordings, label).toEqual(0);
}

/** the call's winner is awarded the exit waiting in their next matchUp, on the side they stand on, and has gone on */
function expectAwarded(matchUpId: string, label: string) {
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  const byId = (id?: string): any => matchUps?.find((matchUp: any) => matchUp.matchUpId === id);
  const source = byId(matchUpId);
  const winnerId = source.sides.find((side: any) => side.sideNumber === source.winningSide).participantId;
  const next = byId(source.winnerMatchUpId);
  expect([WALKOVER, DEFAULTED], label).toContain(next.matchUpStatus);
  expect(next.sides.find((side: any) => side.sideNumber === next.winningSide)?.participantId, label).toEqual(winnerId);
  const beyond = byId(next.winnerMatchUpId);
  if (beyond)
    expect(
      beyond.sides.map((side: any) => side.participantId),
      label,
    ).toContain(winnerId);
}

const PLAYED = 'a played result';
const RESULTS = [PLAYED, WALKOVER, DEFAULTED, RETIRED];
const BOTH = [0, 1];
const PAIRS = [
  [DOUBLE_WALKOVER, DOUBLE_WALKOVER],
  [DOUBLE_DEFAULT, DOUBLE_DEFAULT],
  [DOUBLE_WALKOVER, DOUBLE_DEFAULT],
];

// the named first-round matchUps all double exits, in the order entered; then each of the first pair is given a winner
it.each<[string, number, number[], boolean, boolean, string[], number[]]>([
  [SINGLE_ELIMINATION, 4, [1, 2], true, true, RESULTS, BOTH],
  [SINGLE_ELIMINATION, 8, [1, 2], false, true, RESULTS, BOTH],
  // two convergences on the way, so the winner is awarded two waiting exits
  [SINGLE_ELIMINATION, 16, [1, 2, 3, 4], true, true, RESULTS, BOTH],
  [SINGLE_ELIMINATION, 16, [3, 4, 1, 2], false, false, RESULTS, BOTH],
  // the loser takes the seat the unwind frees, opposite the other double exit's BYE, and goes on past it
  [FEED_IN_CHAMPIONSHIP_TO_SF, 16, [1, 2], true, false, RESULTS, BOTH],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16, [1, 2], true, false, RESULTS, BOTH],
  [CURTIS_CONSOLATION, 16, [1, 2], true, true, [PLAYED, RETIRED], BOTH],
  [DOUBLE_ELIMINATION, 8, [1, 2], true, true, [PLAYED, RETIRED], BOTH],
  [OLYMPIC, 8, [1, 2], true, true, [PLAYED, RETIRED], BOTH],
  [COMPASS, 8, [1, 2], true, false, RESULTS, BOTH],
  // the loser carries their exit past the BYE
  [COMPASS, 16, [1, 2], true, true, [WALKOVER, DEFAULTED], [1]],
  [FIRST_MATCH_LOSER_CONSOLATION, 16, [1, 2], true, true, RESULTS, [1]],
])(
  'a double exit that met its neighbour, given a winner: %s of %s, double exits at %j, doubleExitPropagateBye %s, propagateExitStatus %s',
  (drawType, drawSize, exits, policy, propagateExitStatus, results, corrected) => {
    const drawn = `${drawType} ${drawSize} exits ${exits.join('')} policy ${policy} carried ${propagateExitStatus}`;
    for (const [pair, statuses] of PAIRS.entries())
      for (const result of results)
        for (const index of corrected) {
          generate({ drawType, drawSize, policy });
          const { structureName } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
          for (const [at, roundPosition] of exits.entries()) {
            const { matchUpId } = matchUpAt(structureName, 1, roundPosition);
            const outcome = { matchUpStatus: statuses[at % statuses.length] };
            const params = { propagateExitStatus: true, matchUpId, outcome, drawId };
            expect(tournamentEngine.setMatchUpStatus(params).success).toEqual(true);
          }
          const { matchUpId } = matchUpAt(structureName, 1, exits[index]);
          const label = `${statuses.join(' and ')}: ${exits[index]} given ${result}`;
          const outcome = { winningSide: 1, ...(result === PLAYED ? {} : { matchUpStatus: result }) };
          const scenario = `${drawn} pair ${pair} corrected ${index} ${result}`;
          compare({ matchUpId, propagateExitStatus, outcome, drawId }, label, scenario);
          expectAwarded(matchUpId, label);
        }
  },
);

type Step = [
  structureName: string,
  roundNumber: number,
  roundPosition: number,
  matchUpStatus?: string,
  winningSide?: number,
];
const MAIN = 'Main';
const FED = 'Consolation';

// each step entered in turn, the last one the call compared
it.each<[string, Draw, boolean, Step[]]>([
  [
    'a first winner awarded an exit a BYE sent on',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, policy: true },
    true,
    [
      [MAIN, 1, 3, undefined, 2],
      [MAIN, 1, 4, undefined, 1],
      [MAIN, 2, 2, undefined, 2],
      [FED, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 1, undefined, 1],
      [FED, 2, 1, undefined, 1],
    ],
  ],
  [
    'a first winner by a walkover awarded an exit a BYE sent on',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, policy: false },
    false,
    [
      [MAIN, 1, 1, DOUBLE_DEFAULT],
      [MAIN, 1, 2, undefined, 1],
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 1, 4, undefined, 2],
      [FED, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 2, 2, undefined, 2],
      [MAIN, 3, 1, DOUBLE_WALKOVER],
      [FED, 2, 1, WALKOVER, 2],
    ],
  ],
  [
    'a double exit given a winner, who is awarded an exit a BYE sent on',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 13, policy: true },
    false,
    [
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 1, 3, undefined, 2],
      [FED, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 2, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 7, WALKOVER, 2],
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 2, 4, WALKOVER, 2],
      [MAIN, 2, 1, DOUBLE_WALKOVER],
      [FED, 2, 1, DOUBLE_DEFAULT],
      [MAIN, 1, 5, DOUBLE_WALKOVER],
      [MAIN, 3, 2, WALKOVER, 1],
      [FED, 4, 2, DOUBLE_DEFAULT],
      [FED, 4, 2, undefined, 2],
    ],
  ],
  [
    'a double exit given a winner, whose lower position puts them on the other side of the matchUp they go on into',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 7, policy: true },
    true,
    [
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 1, 3, undefined, 2],
      [MAIN, 2, 1, undefined, 2],
      [MAIN, 1, 4, DOUBLE_WALKOVER],
      [FED, 2, 2, DOUBLE_DEFAULT],
      [FED, 2, 2, WALKOVER, 1],
    ],
  ],
])('%s', (label, draw, propagateExitStatus, steps) => {
  generate(draw);
  const calls = steps.map(([structureName, roundNumber, roundPosition, matchUpStatus, winningSide]) => {
    const { matchUpId } = matchUpAt(structureName, roundNumber, roundPosition);
    const outcome = { ...(matchUpStatus && { matchUpStatus }), ...(winningSide && { winningSide }) };
    return { matchUpId, propagateExitStatus, outcome, drawId };
  });
  const call = calls[calls.length - 1];
  for (const step of calls.slice(0, -1)) expect(tournamentEngine.setMatchUpStatus(step).success).toEqual(true);
  compare(call, label, label);
  expectAwarded(call.matchUpId, label);
});
