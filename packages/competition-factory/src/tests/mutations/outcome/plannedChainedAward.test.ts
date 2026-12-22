import { objectGraph, sortedJson, storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { assertDirectAward } from '@Tests/testHarness/outcome/compareCrossing';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, DEFAULTED, WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import type { Tournament } from '@Types/tournamentTypes';
import {
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  SINGLE_ELIMINATION,
  OLYMPIC,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

/**
 * A position awarded a double exit's pending exit goes on into the next matchUp of the structure. Where that matchUp
 * holds another double exit's pending exit and nobody stands in it, the old writer's nested assignment awards that
 * exit too and sends the position on again (`onwardAward`). The winner's arrival and the loser's across their link both
 * chain this way.
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedChainedAward.json`). The expectation was taken from the same call with the chained award withheld, so
 * read off the old writer's run on a copy of the record; that reference run is played when the expectations are saved
 * (`OUTCOME_SAVE_EXPECTATIONS=1`), and otherwise only for a call whose stored record is not the saved one, which is
 * then checked on its own as a direct award. The South crossing has its own expectations below. Otherwise the planned
 * call leaves the same stored record, whatever order its keys were written in, the same return and the same notices
 * on every topic, compared as object graphs; where the call's own loser carries an exit across a link the notices are
 * compared by value within each topic's batch. The planned call makes no recording.
 *
 * In COMPASS the next matchUp can send its own loser across a link.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/planShared', async (importOriginal) => {
  const actual: any = await importOriginal();
  // withheld: an award whose position goes on into a second award is not offered
  const unchained = (award: any) => (planner.withheld && award?.onward?.award ? undefined : award);
  return {
    ...actual,
    producedLoserArrival: (...args: any[]) => unchained(actual.producedLoserArrival(...args)),
    pendingProducedArrival: (...args: any[]) => unchained(actual.pendingProducedArrival(...args)),
    // the admission asks the winner's award inside the module: asked here of the same withheld award
    awardedArrival: (view: any, write: any, carries: boolean) =>
      !!unchained(actual.pendingProducedArrival(view, write, !carries)) ||
      (!carries && !!actual.waitingExitArrival(view, write)),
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

const drawId = 'chained-award';
const counts = { planned: 0, relayed: 0 };
const saved = savedExpectations<{ recordings?: number }>('plannedChainedAward');

// In OLYMPIC a carried exit meets another pending exit in South.
// Build the expected graph on a detached copy of the recorded arm. Pin the
// two recipient IDs so a blank, timestamp or missing notice elsewhere fails.
function southCrossing(record: Tournament, notices: [string, unknown, string][], prior: string) {
  const structures = record.events![0].drawDefinitions![0].structures!;
  const south = structures.find((s) => s.structureName === 'South')!;
  const west = structures.find((s) => s.structureName === 'West')!;
  if (!('matchUps' in south)) throw new Error('South must be a knockout structure');
  const at = (round: number) => south.matchUps!.find((m) => m.roundNumber === round && m.roundPosition === 1)!;
  const first = at(1);
  const final = at(2);
  const blank = { scoreStringSide1: '', scoreStringSide2: '' };
  const resets = [first, ...(final.matchUpStatus === WALKOVER ? [final] : [])];
  for (const m of resets) {
    expect(m.score).toStrictEqual(blank);
    delete m.score;
  }
  const before = '2026-10-25T00:00:00.000Z';
  const now = '2026-10-25T00:01:00.000Z';
  expect(final.schedule!.scoredTime).toBe(before);
  final.schedule!.scoredTime = now;
  for (const notice of notices) {
    const [topic, , json] = notice;
    const context = topic === topicConstants.UPDATE_INCONTEXT_MATCHUP;
    let items = JSON.parse(json, (_, value) => {
      if (value?.score && resets.some((m) => m.matchUpId === value.matchUpId)) {
        expect(value.score).toStrictEqual(context ? {} : blank);
        delete value.score;
      }
      if (value?.matchUpId === final.matchUpId && value.schedule?.scoredTime === before)
        value.schedule.scoredTime = now;
      return value;
    });
    if (topic === topicConstants.MODIFY_DRAW_DEFINITION) {
      expect(items[0].structureId).toBe(west.structureId);
      items[0].structureId = south.structureId;
    }
    // Dropping a reset on a standing walkover leaves its visible result unchanged.
    if (context && prior === WALKOVER) {
      const kept = items.filter(
        (item: { inContextMatchUp: { matchUpId: string } }) => item.inContextMatchUp.matchUpId !== final.matchUpId,
      );
      expect(kept).toHaveLength(items.length - 1);
      items = kept;
    }
    notice[2] = JSON.stringify(items);
  }
}

function play(prepared: any, params: any, withheld: boolean, southPrior?: string) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, unknown, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, objectGraph(payloads), JSON.stringify(payloads)]),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
  const copy = southPrior && structuredClone([toBePlayed.score, storedRecord(), result] as const);
  if (copy) southCrossing(copy[1], notices, southPrior);
  return {
    record: sortedJson(copy ? copy[1] : tournamentEngine.getTournament().tournamentRecord),
    graph: copy ? objectGraph(copy) : storedGraph(result),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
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

// an exit the call's own loser carries across a link announces the same notices, each topic's batch in another order
const byTopicAndValue = (notices: [string, unknown, string][]) =>
  notices.map(([topic, , json]) => [topic, (JSON.parse(json) as unknown[]).map((item) => sortedJson(item)).sort()]);

/** a run as it is compared: the return with its stack shape and stored-object graph, the stored record, the notices */
const observed = (run: ReturnType<typeof play>, carried: boolean) => ({
  results: { result: run.result, arrayStack: run.arrayStack, graph: run.graph },
  record: run.record,
  notices: carried ? byTopicAndValue(run.notices) : run.notices,
});

/**
 * A planned call whose stored record is not the saved one: the reference run is played after all, and the planned call
 * is checked against it as a direct award. A record that is the reference's own leaves the saved expectation unmet.
 */
function compareDirectAward(prepared: any, params: any, context: string, differing: string[], prior?: string) {
  const read = withoutWinnerArrivals(() => play(prepared, params, true, prior));
  const previous = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const own = play(prepared, params, false);
  expect(own.record === read.record ? differing : [], context).toEqual([]);
  expect(own.result, context).toEqual(read.result);
  expect(own.arrayStack, context).toEqual(read.arrayStack);
  expect(read.recordings, context).toBe(1);
  assertDirectAward(prepared, previous, own, context);
}

function compareCall(prepared: any, params: any, context: string, label: string) {
  const carried = !!params.propagateExitStatus && [WALKOVER, DEFAULTED].includes(params.outcome.matchUpStatus);
  const draw = prepared.events[0].drawDefinitions[0];
  const south =
    carried &&
    draw.drawType === OLYMPIC &&
    draw.structures.find((s: { structureName: string }) => s.structureName === 'South');
  const prior = south
    ? south.matchUps.find((m: { roundNumber: number }) => m.roundNumber === 2).matchUpStatus
    : undefined;
  // the reference run, played only when the expectations are saved: the chained award withheld, so the call is read
  // off the old writer's run on a copy of the record
  const expected = saved.expectation(label, () => {
    const read = withoutWinnerArrivals(() => play(prepared, params, true, prior));
    return { observed: observed(read, carried), facts: read.recordings ? { recordings: read.recordings } : {} };
  });
  expect(expected, context).toBeDefined();
  const own = play(prepared, params, false);
  const differing = saved.differing(expected!, observed(own, carried));
  if (differing.includes('record')) compareDirectAward(prepared, params, context, differing, prior);
  else expect(differing, context).toEqual([]);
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
      // the neighbouring pair both exit: the double exit they make a round on leaves its produced exit pending where
      // the first award's position goes on to, in the main structure and in the one its losers feed
      for (const neighbour of [2, 3]) {
        const result = tournamentEngine.setMatchUpStatus({
          outcome: { matchUpStatus: doubleExit },
          matchUpId: pair[neighbour].matchUpId,
          propagateExitStatus: true,
          drawId,
        });
        expect(result.success).toEqual(true);
      }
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

it.each([
  [SINGLE_ELIMINATION, 16, 48],
  [SINGLE_ELIMINATION, 32, 48],
  [FIRST_ROUND_LOSER_CONSOLATION, 16, 48],
  [FIRST_ROUND_LOSER_CONSOLATION, 32, 48],
  [MODIFIED_FEED_IN_CHAMPIONSHIP, 16, 48],
  [OLYMPIC, 16, 48],
])('%s of %s: the chained award is planned as the recorded call writes it', (drawType, drawSize, least) => {
  const before = counts.planned;
  compare(drawType, drawSize);
  expect(counts.planned - before).toBeGreaterThanOrEqual(least);
});

afterAll(() => saved.close());

it('COMPASS plans the chained awards with a proved loser crossing', () => {
  const before = { ...counts };
  compare(COMPASS, 16);
  expect(counts.planned - before.planned).toEqual(64);
  expect(counts.relayed - before.relayed).toEqual(0);
});
