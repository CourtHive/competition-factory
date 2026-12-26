import { play as fixture, standaloneFull } from '@Tests/testHarness/outcome/directionFixtures';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  SINGLE_ELIMINATION,
  OLYMPIC,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A double exit is cleared, or given a winner, and what it sent on is taken back.
 *
 * Where the winner's path reaches a matchUp in which another double exit's produced exit waits with nobody on it, that
 * exit is not this one's to take back: the old writer's walk keeps it and ends there (`standingForeignExit`). Where the
 * seat its loser would have taken stands beside another BYE, the freed seat takes the place of the BYE that went on, in
 * each matchUp a BYE still holds and in the first that none does (`relayedDoubleByeSeatOps`). Where that seat's BYE sent a
 * participant on to be awarded a waiting exit, they come back and the exit waits again (`awardSentOnOps`).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedDoubleExitUnwind.json`): the same stored record, the same return and the same notices on each topic.
 * The expectation was taken from the same call with the unwind's path withheld, so read off the old writer's run on a
 * copy of the record; that reference run is played only when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/unwindPath', async (importOriginal) => {
  const actual: any = await importOriginal();
  return { ...actual, unwoundPath: (...args: any[]) => (planner.withheld ? undefined : actual.unwoundPath(...args)) };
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

const drawId = 'double-exit-unwind';
const saved = savedExpectations('plannedDoubleExitUnwind');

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

const CLEARED = { matchUpStatus: TO_BE_PLAYED, winningSide: undefined, score: { sets: [] } };

const mainMatchUps = () => {
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const first = matchUps.find((matchUp: any) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
  return matchUps.filter((matchUp: any) => matchUp.structureId === first?.structureId);
};
const mainMatchUp = (roundNumber: number, roundPosition: number) =>
  mainMatchUps().find((matchUp: any) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition);

// an unwind's notices are compared by value within each topic. Not compared: the order the two writers deliver them in,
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

type Setup = { drawType: string; drawSize: number; exits: number[]; policy: boolean };

/** the named first-round matchUps of the main structure all double exits, the first of them the one unwound */
function prepare({ drawType, drawSize, exits, policy }: Setup, doubleExit: string) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: policy } },
    drawProfiles: [{ drawType, drawSize, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  for (const roundPosition of exits) {
    const result = tournamentEngine.setMatchUpStatus({
      matchUpId: mainMatchUp(1, roundPosition).matchUpId,
      outcome: { matchUpStatus: doubleExit },
      propagateExitStatus: true,
      drawId,
    });
    expect(result.success).toEqual(true);
  }
  return structuredClone(tournamentEngine.getTournament().tournamentRecord);
}

/** what the waiting matchUp stores of its result */
const held = ({ matchUpStatus, winningSide, drawPositions, sideExitProvenance }: any) =>
  sortedJson({ matchUpStatus, winningSide, drawPositions, sideExitProvenance });

const OUTCOMES: [string, any][] = [
  ['cleared', CLEARED],
  ...[1, 2].map((winningSide): [string, any] => [
    `won by side ${winningSide}`,
    mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome,
  ]),
];

/** a run as it is compared: the return with its stack shape, the stored record, the notices by topic and value */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack },
  record: run.record,
  notices: byTopicAndValue(run.notices),
});

/** the call planned, compared with the saved expectation `scenario`: the same record, return and notices */
function compare(prepared: any, params: any, label: string, scenario: string) {
  // the reference run, played only when the expectations are saved: the unwind's path withheld, so the call is read
  // off the old writer's run on a copy of the record
  const expected = saved.expectation(scenario, () => {
    const read = play(prepared, params, true);
    expect(read.recordings, label).toEqual(1);
    return { observed: observed(read), facts: {} };
  });
  expect(expected, label).toBeDefined();
  const own = play(prepared, params, false);
  expect(saved.differing(expected!, observed(own)), label).toEqual([]);
  expect(own.result.success, label).toEqual(true);
  return own;
}

const unwound = (exits: number[], outcome: any) => ({
  matchUpId: mainMatchUp(1, exits[0]).matchUpId,
  propagateExitStatus: true,
  outcome,
  drawId,
});

const NEXT = { exits: [1, 3, 4], waiting: [3, 1] as [number, number] };
const TWO_ON = { exits: [1, 5, 6, 7, 8], waiting: [4, 1] as [number, number] };
const PAST_CONVERGENCE = { exits: [1, 2, 5, 6, 7, 8], waiting: [4, 1] as [number, number] };
const ALL = OUTCOMES.length;

// The planned outcomes of each row start with the clear, then the two winners.
it.each([
  ['the next round', SINGLE_ELIMINATION, true, NEXT, ALL],
  ['the next round', SINGLE_ELIMINATION, false, NEXT, ALL],
  ['the next round', FEED_IN_CHAMPIONSHIP, true, NEXT, ALL],
  ['the next round', CURTIS_CONSOLATION, true, NEXT, ALL],
  ['the next round', CURTIS_CONSOLATION, false, NEXT, ALL],
  ['two rounds on', SINGLE_ELIMINATION, true, TWO_ON, ALL],
  ['two rounds on', SINGLE_ELIMINATION, false, TWO_ON, ALL],
  ['two rounds on', FEED_IN_CHAMPIONSHIP, true, TWO_ON, ALL],
  ['two rounds on', FEED_IN_CHAMPIONSHIP, false, TWO_ON, ALL],
  ['past a convergence', SINGLE_ELIMINATION, true, PAST_CONVERGENCE, ALL],
  ['past a convergence', SINGLE_ELIMINATION, false, PAST_CONVERGENCE, ALL],
  ['past a convergence', FEED_IN_CHAMPIONSHIP, true, PAST_CONVERGENCE, ALL],
  // The clear alone: changedWinner.test.ts holds a winner given here to the fresh draw.
  ['the next round', FEED_IN_CHAMPIONSHIP, false, NEXT, 1],
  ['past a convergence', FEED_IN_CHAMPIONSHIP, false, PAST_CONVERGENCE, 0],
])('a waiting exit %s: %s, doubleExitPropagateBye %s', (where, drawType, policy, { exits, waiting }, planned) => {
  for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
    for (const [index, [label, outcome]] of OUTCOMES.entries()) {
      if (index > 0 && drawType === FEED_IN_CHAMPIONSHIP && !policy && where !== 'two rounds on') continue;
      const context = `${doubleExit} ${label}`;
      const prepared = prepare({ drawType, drawSize: 32, policy, exits }, doubleExit);
      const before = mainMatchUp(...waiting);
      expect([WALKOVER, DEFAULTED]).toContain(before.matchUpStatus);
      expect(before.winningSide).toBeUndefined();
      const scenario = `waiting ${where}: ${drawType} policy ${policy} ${doubleExit} outcome ${index}`;
      const own = compare(prepared, unwound(exits, outcome), context, scenario);
      expect(own.recordings, context).toEqual(index < planned ? 0 : 1);
      const after = tournamentEngine.findMatchUp({ matchUpId: before.matchUpId, inContext: true, drawId }).matchUp;
      expect(held(after), context).toEqual(held(before));
    }
});

it.each([
  // the BYE alone in the next matchUp
  [FIRST_ROUND_LOSER_CONSOLATION, 16, [1, 2], true],
  [FIRST_ROUND_LOSER_CONSOLATION, 16, [1, 2, 3, 4], true],
  [CURTIS_CONSOLATION, 16, [1, 2], true],
  [OLYMPIC, 8, [1, 2], true],
  [COMPASS, 8, [1, 2], true],
  // a BYE in each matchUp it went on through, the cleared seat's neighbour's or the other's sent on
  [FIRST_MATCH_LOSER_CONSOLATION, 16, [1, 2], true],
  [FIRST_MATCH_LOSER_CONSOLATION, 16, [2, 1], true],
  [FIRST_MATCH_LOSER_CONSOLATION, 16, [1, 2, 3, 4], true],
  [FIRST_MATCH_LOSER_CONSOLATION, 32, [1, 2, 3, 4, 5, 6, 7, 8], true],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16, [1, 2, 7, 8], true],
  [COMPASS, 16, [1, 2], true],
  // The open position replaces the BYE and stops at the next match.
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16, [1, 2, 3, 4], true],
])('a seat freed beside a BYE: %s of %s, double exits at %j', (drawType, drawSize, exits, planned) => {
  for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
    const prepared = prepare({ drawType, drawSize, policy: true, exits }, doubleExit);
    const scenario = `freed: ${drawType} ${drawSize} exits ${exits.join('')} ${doubleExit}`;
    const own = compare(prepared, unwound(exits, CLEARED), doubleExit, scenario);
    expect(own.recordings, doubleExit).toEqual(planned ? 0 : 1);
  }
});

const WON = { winningSide: 1 };
const WALKED_OVER = { matchUpStatus: WALKOVER, winningSide: 1 };
const DOUBLE = 'a double exit';
// what a step entered, as a saved expectation's label names it
const stepNames = new Map<unknown, string>([
  [WON, 'won'],
  [WALKED_OVER, 'walked over'],
  [DOUBLE, 'double'],
]);

/** how many consolation exits have awarded somebody */
const awards = () =>
  (tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter(
    (matchUp: any) =>
      matchUp.structureId !== mainMatchUp(1, 1).structureId &&
      [WALKOVER, DEFAULTED].includes(matchUp.matchUpStatus) &&
      matchUp.winningSide,
  ).length;

// each step a first-round matchUp and its outcome, in the order entered; then the one named is cleared
it.each<[string, boolean, [number, any][], number, number]>([
  [
    FEED_IN_CHAMPIONSHIP,
    true,
    [
      [3, DOUBLE],
      [1, DOUBLE],
      [2, WON],
      [4, WALKED_OVER],
    ],
    3,
    0,
  ],
  [
    FEED_IN_CHAMPIONSHIP,
    true,
    [
      [3, WALKED_OVER],
      [2, WON],
      [1, DOUBLE],
      [4, DOUBLE],
    ],
    4,
    0,
  ],
  [
    FIRST_MATCH_LOSER_CONSOLATION,
    true,
    [
      [4, WON],
      [3, DOUBLE],
      [1, DOUBLE],
      [2, WALKED_OVER],
    ],
    3,
    0,
  ],
  [
    FIRST_ROUND_LOSER_CONSOLATION,
    true,
    [
      [3, DOUBLE],
      [1, DOUBLE],
      [2, WALKED_OVER],
      [4, WON],
    ],
    3,
    0,
  ],
  [
    FEED_IN_CHAMPIONSHIP,
    false,
    [
      [3, DOUBLE],
      [2, WON],
      [1, DOUBLE],
      [4, WALKED_OVER],
    ],
    3,
    0,
  ],
])(
  'an award a BYE sent a participant on to: %s, doubleExitPropagateBye %s, %j',
  (drawType, policy, steps, cleared, read) => {
    for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
      prepare({ drawType, drawSize: 8, policy, exits: [] }, doubleExit);
      for (const [roundPosition, entered] of steps) {
        const outcome = entered === DOUBLE ? { matchUpStatus: doubleExit } : entered;
        const { matchUpId } = mainMatchUp(1, roundPosition);
        const result = tournamentEngine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
        expect(result.success).toEqual(true);
      }
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      const before = awards();
      const entered = steps.map(([roundPosition, step]) => `${roundPosition}${stepNames.get(step)}`).join(' ');
      const scenario = `sent on: ${drawType} policy ${policy} ${entered} cleared ${cleared} ${doubleExit}`;
      const own = compare(prepared, unwound([cleared], CLEARED), doubleExit, scenario);
      expect(own.recordings, doubleExit).toEqual(read);
      expect(awards(), doubleExit).toEqual(before - 1);
    }
  },
);

// the exit that awarded them was sent on from the first round, and the double exit unwound is a second-round one
it.each(OUTCOMES)(
  'an award a BYE sent a participant on to, in a draw of eleven: the double exit %s',
  (label, outcome) => {
    const setup = standaloneFull.setup ?? [];
    const at = setup.findIndex((step, index) => {
      const before = setup[index - 1]?.target;
      return (
        step.target.roundNumber === 2 && step.target.roundPosition === 2 && before?.structureName === 'Consolation'
      );
    });
    fixture({ ...standaloneFull, setup: setup.slice(0, at), steps: [] });
    const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    const target = tournamentEngine
      .allDrawMatchUps({ drawId: 'd', inContext: true })
      .matchUps?.find(
        (matchUp: any) => matchUp.structureName === 'Main' && matchUp.roundNumber === 2 && matchUp.roundPosition === 2,
      );
    expect(target?.matchUpStatus).toEqual(DOUBLE_WALKOVER);
    const own = compare(
      prepared,
      { matchUpId: target?.matchUpId, propagateExitStatus: true, drawId: 'd', outcome },
      label,
      `sent on, a draw of eleven: ${label}`,
    );
    expect(own.recordings).toEqual(0);
  },
);
