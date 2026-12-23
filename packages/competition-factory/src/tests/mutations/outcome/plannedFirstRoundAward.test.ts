import { objectGraph, sortedJson, storedGraph } from '@Tests/testHarness/outcome/objectGraph';
import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { assertDirectAward } from '@Tests/testHarness/outcome/compareCrossing';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  OLYMPIC,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A loser arriving in a first round of the structure their link feeds, where the paired feeder's double exit left its
 * produced exit pending: the exit is awarded to the arrival and their position goes on (`producedLoserArrival`). The
 * matchUp holds both its positions from the start, and the one the double exit fed stays (`standingOpposite`).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedFirstRoundAward.json`): the same stored record, the same return and the same notices on every topic,
 * compared as object graphs, in whatever order a topic delivers them. The expectation was taken from the same call
 * with the planner withheld, so read off the old writer's run on a copy of the record; that reference run is played
 * when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`), and otherwise only for a call whose stored record
 * is not the saved one, which is then checked on its own as a direct award. The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    producedLoserArrival: (...args: any[]) => {
      const award = actual.producedLoserArrival(...args);
      return planner.withheld && award?.standing ? undefined : award;
    },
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

const drawId = 'first-round-award';
const counts = { planned: 0, relayed: 0 };
const saved = savedExpectations<{ recordings?: number }>('plannedFirstRoundAward');

// Without the temporary score the records agree. The two writers still name
// different origins for one notice. Check the original batch against the saved
// graph and change only the known field on a copy for the direct comparison.
function directBatch(topic: string, payloads: any[], drawType: string) {
  if (drawType === OLYMPIC && topic === topicConstants.MODIFY_DRAW_DEFINITION) {
    const copy = structuredClone(payloads);
    expect(copy).toHaveLength(1);
    const structures = copy[0].drawDefinition.structures;
    const id = (name: string) =>
      structures.find((s: { structureName: string }) => s.structureName === name).structureId;
    expect(copy[0].structureId).toBe(id('West'));
    copy[0].structureId = id('South');
    return copy;
  }
  if (drawType === FIRST_MATCH_LOSER_CONSOLATION && topic === topicConstants.MODIFY_MATCHUP) {
    const copy = structuredClone(payloads);
    const byes = copy.filter(({ matchUp }) => matchUp.matchUpStatus === BYE);
    expect(byes).toHaveLength(1);
    expect(byes[0]).toMatchObject({ context: 'modifyMatchUpScore', matchUp: { roundNumber: 2, roundPosition: 1 } });
    byes[0].context = 'progressExitStatus';
    return copy;
  }
  return payloads;
}

function play(prepared: any, params: any, withheld: boolean, noticeOrigin?: string) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, unknown, string][] = [];
  const direct: typeof notices = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => {
          // the order a topic's notices are delivered in is not compared
          const delivered = payloads.toSorted((a, b) => sortedJson(a).localeCompare(sortedJson(b)));
          // a notice's key order is not compared
          notices.push([topic, objectGraph(delivered), sortedJson(delivered)]);
          if (noticeOrigin) {
            const adjusted = directBatch(topic, payloads, noticeOrigin).toSorted((a, b) =>
              sortedJson(a).localeCompare(sortedJson(b)),
            );
            direct.push([topic, objectGraph(adjusted), sortedJson(adjusted)]);
          }
        },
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
    direct,
    notices,
    result,
  };
}

const scored = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide }).outcome;
const retired = (winningSide: number) =>
  mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 2-1', matchUpStatus: RETIRED, winningSide }).outcome;
const RESULTS: [string, (winningSide: number) => any][] = [
  ['a scored result', scored],
  ['a WALKOVER', (winningSide) => ({ matchUpStatus: WALKOVER, winningSide })],
  ['a DEFAULTED', (winningSide) => ({ matchUpStatus: DEFAULTED, winningSide })],
  ['a RETIRED', retired],
];

const firstRound = () => {
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const first = matchUps.find((matchUp: any) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1);
  return matchUps
    .filter((matchUp: any) => matchUp.structureId === first?.structureId && matchUp.roundNumber === 1)
    .sort((a: any, b: any) => a.roundPosition - b.roundPosition);
};

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the notices */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: run.notices,
});

/**
 * A planned call whose stored record is not the saved one: the reference run is played after all, and the planned call
 * is checked against it as a direct award. A record that is the reference's own leaves the saved expectation unmet.
 */
function compareDirectAward(prepared: any, params: any, context: string, differing: string[]) {
  const read = withoutWinnerArrivals(() => play(prepared, params, true));
  const previous = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const own = play(prepared, params, false);
  expect(own.record === read.record ? differing : [], context).toEqual([]);
  expect(own.result, context).toEqual(read.result);
  expect(own.arrayStack, context).toEqual(read.arrayStack);
  expect(read.recordings, context).toBe(1);
  assertDirectAward(prepared, previous, own, context);
}

function compareCall(prepared: any, params: any, context: string, label: string) {
  // the reference run, played only when the expectations are saved: the planner withheld, so the call is read off the
  // old writer's run on a copy of the record
  const expected = saved.expectation(label, () => {
    const read = withoutWinnerArrivals(() => play(prepared, params, true));
    return { observed: observed(read), facts: read.recordings ? { recordings: read.recordings } : {} };
  });
  expect(expected, context).toBeDefined();
  const own = play(prepared, params, false);
  const differing = saved.differing(expected!, observed(own));
  if (differing.includes('record')) compareDirectAward(prepared, params, context, differing);
  else if (differing.length) {
    expect(differing, context).toEqual(['notices']);
    expect(params.propagateExitStatus).toBe(true);
    expect([WALKOVER, DEFAULTED]).toContain(params.outcome.matchUpStatus);
    const drawType = prepared.events[0].drawDefinitions[0].drawType;
    expect([OLYMPIC, FIRST_MATCH_LOSER_CONSOLATION]).toContain(drawType);
    const read = withoutWinnerArrivals(() => play(prepared, params, true, drawType));
    expect(saved.differing(expected!, observed(read)), context).toEqual([]);
    expect(own.notices, context).toStrictEqual(read.direct);
  }
  if (!expected!.facts.recordings) return;
  if (own.recordings) counts.relayed += 1;
  else counts.planned += 1;
}

function compare(drawType: string, drawSize: number) {
  for (const doubleExit of [DOUBLE_WALKOVER, DOUBLE_DEFAULT])
    for (const exited of [0, 1]) {
      setClock('2026-10-25T00:00:00.000Z');
      mocksEngine.generateTournamentRecord({
        policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
        drawProfiles: [{ drawType, drawSize, drawId }],
        nonRandom: 400101,
        setState: true,
      });
      const pair = firstRound();
      const entered = tournamentEngine.setMatchUpStatus({
        outcome: { matchUpStatus: doubleExit },
        matchUpId: pair[exited].matchUpId,
        propagateExitStatus: true,
        drawId,
      });
      expect(entered.success).toEqual(true);
      const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
      for (const [at, [label, outcome]] of RESULTS.entries())
        for (const propagateExitStatus of [undefined, true])
          for (const winningSide of [1, 2]) {
            const params = {
              matchUpId: pair[1 - exited].matchUpId,
              outcome: outcome(winningSide),
              propagateExitStatus,
              drawId,
            };
            const context = `${doubleExit}, then ${label} won by side ${winningSide}, propagateExitStatus ${propagateExitStatus}`;
            const carried = propagateExitStatus ? ' carried' : '';
            compareCall(
              prepared,
              params,
              context,
              `${drawType} ${drawSize} ${doubleExit} exited ${exited} result ${at} side ${winningSide}${carried}`,
            );
          }
    }
}

describe.each([
  [COMPASS, 16],
  [OLYMPIC, 16],
  [DOUBLE_ELIMINATION, 8],
  [CURTIS_CONSOLATION, 16],
  [FEED_IN_CHAMPIONSHIP, 16],
  [FEED_IN_CHAMPIONSHIP_TO_SF, 16],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16],
  [FIRST_ROUND_LOSER_CONSOLATION, 16],
])('%s of %s', (drawType, drawSize) => {
  it('the pending exit awarded to the arriving loser is planned as the recorded call writes it', () =>
    compare(drawType, drawSize));
});

it.each([16, 32])(
  'FIRST_MATCH_LOSER_CONSOLATION of %s: the arrival that goes on through a BYE is planned',
  (drawSize) => {
    const before = counts.planned;
    compare(FIRST_MATCH_LOSER_CONSOLATION, drawSize);
    expect(counts.planned - before).toBeGreaterThanOrEqual(40);
  },
);

afterAll(() => saved.close());

it('how many of the calls compared with a run of the old writer are planned', () => {
  expect(counts).toEqual({ planned: 544, relayed: 0 });
});
