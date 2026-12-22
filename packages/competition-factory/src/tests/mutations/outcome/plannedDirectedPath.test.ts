import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  CURTIS_CONSOLATION,
  SINGLE_ELIMINATION,
  COMPASS,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

/**
 * A result is cleared, turned into a double exit, or given the other winner, after its winner had gone on past the next
 * matchUp: awarded an exit that waited there, or sent on by a BYE.
 *
 * The winner comes back out of every matchUp on their path (`directedPath`). An awarded exit waits again: for nobody, the
 * new double exit, or the new winner. Each call is played planned from a prepared record and compared with a saved
 * expectation (`saved/plannedDirectedPath.json`): the same stored record, the same return and the same notices on each
 * topic. The expectation was taken from the same call with the path withheld, so read off the old writer's run on a
 * copy of the record; that reference run is played only when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/withdrawal', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    withdrawnClaims: (...args: any[]) => (planner.withheld ? undefined : actual.withdrawnClaims(...args)),
    directedPath: (...args: any[]) => (planner.withheld ? undefined : actual.directedPath(...args)),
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

const drawId = 'directed-path';
const saved = savedExpectations('plannedDirectedPath');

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
const WALKED_OVER = { matchUpStatus: WALKOVER, winningSide: 2 };
const WON = { winningSide: 2 };

const matchUpAt = (structureIndex: number, roundNumber: number, roundPosition: number) => {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[structureIndex];
  return tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureId === structureId &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    ) as any;
};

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

type Place = [structureIndex: number, roundNumber: number, roundPosition: number];

function prepare(drawType: string, drawSize: number, policy: boolean, steps: [Place, any][]) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: policy } },
    drawProfiles: [{ drawType, drawSize, drawId }],
    nonRandom: 400101,
    setState: true,
  });
  for (const [place, outcome] of steps) {
    const { matchUpId } = matchUpAt(...place);
    const result = tournamentEngine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
    expect(result.success).toEqual(true);
  }
  return structuredClone(tournamentEngine.getTournament().tournamentRecord);
}

/** a run as it is compared: the return with its stack shape, the stored record, the notices by topic and value */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack },
  record: run.record,
  notices: byTopicAndValue(run.notices),
});

/** the call planned, compared with the saved expectation `scenario`: the same record, return and notices */
function compare(prepared: any, params: any, label: string, scenario: string) {
  // the reference run, played only when the expectations are saved: the path withheld, so the call is read off the old
  // writer's run on a copy of the record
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

const calls = (place: Place, outcome: any) => ({
  matchUpId: matchUpAt(...place).matchUpId,
  propagateExitStatus: true,
  outcome,
  drawId,
});

const FIRST: Place = [0, 1, 1];
const SECOND: Place = [0, 1, 2];
const NEXT: Place = [0, 2, 1];

it.each([
  [SINGLE_ELIMINATION, true],
  [SINGLE_ELIMINATION, false],
  [FIRST_ROUND_LOSER_CONSOLATION, true],
  [FIRST_MATCH_LOSER_CONSOLATION, true],
  [FEED_IN_CHAMPIONSHIP_TO_SF, true],
  [DOUBLE_ELIMINATION, true],
  [CURTIS_CONSOLATION, true],
  [CURTIS_CONSOLATION, false],
  [COMPASS, true],
  [OLYMPIC, true],
])('%s, doubleExitPropagateBye %s: the result cleared', (drawType, policy) => {
  for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
    for (const decided of [WON, WALKED_OVER])
      for (const exitFirst of [true, false]) {
        const label = JSON.stringify({ doubleExit, decided, exitFirst });
        const steps: [Place, any][] = [
          [FIRST, { matchUpStatus: doubleExit }],
          [SECOND, decided],
        ];
        const prepared = prepare(drawType, 8, policy, exitFirst ? steps : [...steps].reverse());
        const awarded = matchUpAt(...NEXT);
        expect(awarded.winningSide, label).toEqual(2);
        const scenario = `cleared ${drawType} policy ${policy} ${doubleExit} ${decided === WON ? 'won' : 'walked over'} exit first ${exitFirst}`;
        const own = compare(prepared, calls(SECOND, CLEARED), label, scenario);
        expect(own.recordings, label).toEqual(0);
        const waiting = matchUpAt(...NEXT);
        expect(waiting.matchUpStatus, label).toEqual(awarded.matchUpStatus);
        expect(waiting.winningSide, label).toBeUndefined();
        expect(matchUpAt(0, 3, 1).drawPositions?.filter(Boolean) ?? [], label).toEqual([]);
      }
});

it('a result turned into a double exit meets the waiting exit it had been awarded', () => {
  for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
    const prepared = prepare(SINGLE_ELIMINATION, 8, true, [
      [FIRST, { matchUpStatus: doubleExit }],
      [SECOND, WON],
    ]);
    const own = compare(
      prepared,
      calls(SECOND, { matchUpStatus: doubleExit }),
      doubleExit,
      `turned into ${doubleExit}`,
    );
    expect(own.recordings, doubleExit).toEqual(0);
    expect(matchUpAt(...NEXT).matchUpStatus, doubleExit).toEqual(doubleExit);
  }
});

// the second-round loser carries a walkover into the consolation's feed round, where a first-round winner is awarded it
it('an exit a participant carried to the next matchUp', () => {
  const prepared = prepare(FEED_IN_CHAMPIONSHIP, 8, true, [
    ...[1, 2, 3, 4].map((roundPosition): [Place, any] => [[0, 1, roundPosition], WON]),
    [[0, 2, 1], WALKED_OVER],
    [[0, 2, 2], WALKED_OVER],
    [[1, 1, 1], WON],
  ]);
  const { winnerMatchUpId } = matchUpAt(1, 1, 1);
  const find = () => tournamentEngine.findMatchUp({ matchUpId: winnerMatchUpId, inContext: true, drawId }).matchUp;
  const awarded = find();
  expect([awarded.matchUpStatus, !!awarded.winningSide]).toEqual([WALKOVER, true]);
  const own = compare(prepared, calls([1, 1, 1], CLEARED), 'carried', 'carried');
  expect(own.recordings).toEqual(0);
  const waiting = find();
  expect([waiting.matchUpStatus, waiting.winningSide]).toEqual([WALKOVER, undefined]);
  expect(waiting.sides.filter((side: any) => side.participantId).length).toEqual(1);
});

// the old winner's award goes to the new one, whatever the two results were
it.each([SINGLE_ELIMINATION, FIRST_ROUND_LOSER_CONSOLATION, CURTIS_CONSOLATION, COMPASS, OLYMPIC])(
  '%s: the winner changed',
  (drawType) => {
    for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
      for (const decided of [WON, WALKED_OVER])
        for (const [to, changed] of [{ winningSide: 1 }, { matchUpStatus: WALKOVER, winningSide: 1 }].entries()) {
          const label = JSON.stringify({ doubleExit, decided, changed });
          // a walkover carried past the BYE at the loser's seat and carried again by the other side: below
          if (decided === WALKED_OVER && changed.matchUpStatus && drawType !== SINGLE_ELIMINATION) continue;
          const prepared = prepare(drawType, 8, true, [
            [FIRST, { matchUpStatus: doubleExit }],
            [SECOND, decided],
          ]);
          const { participantId } = matchUpAt(...SECOND).sides[0];
          const scenario = `changed ${drawType} ${doubleExit} ${decided === WON ? 'won' : 'walked over'} to ${to}`;
          const own = compare(prepared, calls(SECOND, changed), label, scenario);
          expect(own.recordings, label).toEqual(0);
          const awarded = matchUpAt(...NEXT);
          expect(awarded.sides[awarded.winningSide - 1].participantId, label).toEqual(participantId);
        }
  },
);

// The new loser carries the same label through the BYE. The rewritten award has no score.
it('the new loser carries the walkover past the BYE', () => {
  const prepared = prepare(COMPASS, 8, true, [
    [FIRST, { matchUpStatus: DOUBLE_DEFAULT }],
    [SECOND, WALKED_OVER],
  ]);
  const params = calls(SECOND, { matchUpStatus: WALKOVER, winningSide: 1 });
  const landing = (record: any) =>
    record.events[0].drawDefinitions[0].structures[1].matchUps.find((m: any) => m.roundNumber === 2);
  const scoredTime = '2026-10-25T00:01:00.000Z';
  // the reference run, played only when the expectations are saved: the path withheld, so the call is read off the old
  // writer's run. Its record is saved as the planned call leaves it: the award's blank score gone and its time the call's
  const expected = saved.expectation('the new loser past the BYE', () => {
    const recorded = play(prepared, params, true);
    expect(recorded.recordings).toBe(1);
    const prior = JSON.parse(recorded.record);
    const old = landing(prior);
    expect(old.score).toEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    delete old.score;
    old.schedule.scoredTime = scoredTime;
    return {
      observed: { results: { result: recorded.result }, record: JSON.stringify(prior), notices: [] },
      facts: {},
    };
  });
  expect(expected).toBeDefined();
  const own = play(prepared, params, false);
  expect(own.recordings).toBe(0);
  const next = landing(JSON.parse(own.record));
  expect(next.matchUpStatus).toBe(WALKOVER);
  expect(Object.hasOwn(next, 'score')).toBe(false);
  expect(next.schedule.scoredTime).toEqual(scoredTime);
  const compared = { results: { result: own.result }, record: own.record, notices: [] };
  expect(saved.differing(expected!, compared)).toEqual([]);
});

// the second-round matchUps are double exits, so the consolation's feed round holds BYEs a first-round winner goes past
it.each([
  ['cleared', CLEARED],
  ['given the other winner', { winningSide: 1 }],
])('a winner a BYE sent on: the result %s', (label, outcome) => {
  const prepared = prepare(FEED_IN_CHAMPIONSHIP, 8, true, [
    ...[1, 2, 3, 4].map((roundPosition): [Place, any] => [[0, 1, roundPosition], WON]),
    [[0, 2, 1], { matchUpStatus: DOUBLE_WALKOVER }],
    [[0, 2, 2], { matchUpStatus: DOUBLE_WALKOVER }],
    [[1, 1, 1], WON],
  ]);
  const path = () => {
    const matchUps: any[] = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
    const next = matchUps.find(({ matchUpId }) => matchUpId === matchUpAt(1, 1, 1).winnerMatchUpId);
    return [next, matchUps.find(({ matchUpId }) => matchUpId === next.winnerMatchUpId)];
  };
  const holds = (matchUp: any, participantId: string) =>
    matchUp.sides.some((side: any) => side.participantId === participantId);
  const [loserId, winnerId] = matchUpAt(1, 1, 1).sides.map((side: any) => side.participantId);
  expect(path()[0].matchUpStatus).toEqual(BYE);
  expect(path().every((matchUp) => holds(matchUp, winnerId))).toEqual(true);
  const own = compare(prepared, calls([1, 1, 1], outcome), label, `a BYE sent on: ${label}`);
  expect(own.recordings).toEqual(0);
  expect(path()[0].matchUpStatus).toEqual(BYE);
  expect(path().some((matchUp) => holds(matchUp, winnerId))).toEqual(false);
  expect(path().every((matchUp) => holds(matchUp, loserId))).toEqual(outcome !== CLEARED);
});
